'use client'
import { useEffect, useRef, useState } from 'react'
import { post, rebaseFindings, segmentsFor } from './client-utils.js'
import ConfirmSubmit from './ConfirmSubmit.jsx'
import FeedbackGroups from './FeedbackGroups.jsx'
import StudyFinish from './study/StudyFinish.jsx'

const pauseMs = 2000
function underlined(prompt, findings) {
  return findings.filter(item => Number.isInteger(item.start) && item.end > item.start && item.start >= 0 && item.end <= prompt.length)
}

export default function Workspace({ storageKey, task, condition, mode, onBusy, study }) {
  const [draft, setDraft] = useState(() => ({
    prompt: task.starterPrompt, events: [], firstEditAt: null, submittedAt: null, id: null, ratings: {}, saved: null,
    audits: (study?.attempt.audits || []).filter(row => row.kind === 'highlights').map(row => ({
      ...row.response, requestId: row.id, prompt: study.attempt.prompt, version: row.revision, revision: 9,
    })),
  }))
  const [ready, setReady] = useState(false)
  const [checking, setChecking] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [storageError, setStorageError] = useState('')
  const [hover, setHover] = useState(null)
  const [detailBatch, setDetailBatch] = useState(null)
  const [detailRetry, setDetailRetry] = useState(0)
  const controller = useRef(null)
  const promptRef = useRef(null)
  const hideTimer = useRef(0)
  const hoverSeen = useRef(null)
  const studyRef = useRef(study)
  const auditFailure = useRef(null)
  const carriedHighlights = useRef(null)
  studyRef.current = study
  useEffect(() => {
    if (studyRef.current) {
      setReady(true)
      return () => {
        controller.current?.abort()
        window.clearTimeout(hideTimer.current)
      }
    }
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null')
      if (saved && typeof saved.prompt === 'string' && Array.isArray(saved.events) && Array.isArray(saved.audits) && saved.ratings) setDraft(saved)
    } catch { setStorageError('Could not restore the saved draft. Export your session to keep a copy.') }
    setReady(true)
    return () => {
      controller.current?.abort()
      window.clearTimeout(hideTimer.current)
    }
  }, [storageKey])
  useEffect(() => {
    if (!ready || studyRef.current) return
    try { localStorage.setItem(storageKey, JSON.stringify(draft)); setStorageError('') }
    catch { setStorageError('Browser storage is unavailable or full. Export your session before leaving.') }
  }, [draft, ready, storageKey])
  useEffect(() => { onBusy?.(false); return () => onBusy?.(false) }, [onBusy])
  const staged = condition === 'promptlint' && mode === 'live'
  const auditRevision = staged ? 9 : 4
  const shownPrompt = study ? study.draft.value : draft.prompt
  const promptVersion = study?.draft.revision
  const frozen = Boolean(study?.frozen)
  const currentAudit = [...draft.audits].reverse().find(item => item.prompt === shownPrompt && item.revision === auditRevision
    && (!study || item.version === promptVersion)) || null
  const baseAudit = currentAudit || [...draft.audits].reverse().find(item => typeof item.prompt === 'string' && item.revision === auditRevision)
  const carried = carriedHighlights.current?.audit === baseAudit ? carriedHighlights.current : null
  const liveFindings = baseAudit ? rebaseFindings(carried?.prompt ?? baseAudit.prompt, shownPrompt, carried?.findings ?? baseAudit.findings) : []
  const findings = underlined(shownPrompt, liveFindings)
  function clearHover() {
    hoverSeen.current = null
    setHover(null)
  }
  function auditNow(prompt, source, retryOf) {
    controller.current?.abort()
    const ctrl = new AbortController()
    controller.current = ctrl
    setChecking(true)
    setError('')
    const at = new Date().toISOString()
    const session = studyRef.current
    let entry = session?.draft.latest.current
    setDraft(d => ({ ...d, events: [...d.events, { type: 'auditPress', at, source }].slice(-2000) }))
    const request = { prompt, taskNumber: task.number, mode, ...(staged ? { stage: 'highlights' } : {}) }
    const feedback = session
      ? session.draft.persist(entry).then(async saved => {
        ctrl.signal.throwIfAborted()
        entry = saved
        const response = await session.feedback({ kind: 'highlights', revision: entry.revision, retryOf }, ctrl.signal)
        return response.json()
      })
      : post('/api/audit', request, ctrl.signal)
    feedback
      .then(result => {
        if (ctrl.signal.aborted) return
        auditFailure.current = null
        if (staged) clearHover()
        setDraft(d => ({
          ...d,
          audits: [...d.audits, { ...result, prompt, version: entry?.revision, revision: auditRevision, at: new Date().toISOString() }],
          events: [...d.events, { type: 'auditComplete', at: new Date().toISOString(), count: result.findings.length }].slice(-2000),
        }))
      })
      .catch(e => {
        if (ctrl.signal.aborted || e.name === 'AbortError') return
        auditFailure.current = session ? { requestId: e.requestId, version: entry.revision } : null
        setError(e.message)
        setDraft(d => ({ ...d, events: [...d.events, { type: 'auditError', at: new Date().toISOString(), message: e.message }].slice(-2000) }))
      })
      .finally(() => { if (controller.current === ctrl) { controller.current = null; setChecking(false) } })
  }
  useEffect(() => {
    if (!ready || frozen || (studyRef.current && !studyRef.current.draft.ready)) return undefined
    const prompt = shownPrompt
    if (!prompt.trim() || currentAudit) return undefined
    let cancelled = false
    const timer = setTimeout(() => { if (!cancelled) auditNow(prompt, 'debounce') }, pauseMs)
    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.current?.abort()
      controller.current = null
      setChecking(false)
    }
  }, [ready, shownPrompt, promptVersion, currentAudit, mode, task.number, auditRevision, frozen, study?.draft.ready])
  useEffect(() => {
    if (studyRef.current && !frozen && currentAudit?.requestId && currentAudit.findings.length) {
      studyRef.current.log('audit_rendered', { requestId: currentAudit.requestId }, currentAudit.prompt)
    }
  }, [currentAudit, frozen])
  const detailFailure = useRef(null)
  useEffect(() => {
    if (!ready || !staged || frozen || !baseAudit?.findings.length) return
    const ctrl = new AbortController()
    const session = studyRef.current
    const saved = detailRetry === 0 && session?.attempt.audits?.find(row => row.kind === 'details' && row.revision === baseAudit.version)
    const retryOf = detailFailure.current?.audit === baseAudit ? detailFailure.current.requestId : undefined
    const feedback = saved ? Promise.resolve(saved.response) : session
      ? session.feedback({ kind: 'details', revision: baseAudit.version, retryOf }, ctrl.signal).then(response => response.json())
      : post('/api/audit', {
      stage: 'details', prompt: baseAudit.prompt, taskNumber: task.number, mode,
      findings: baseAudit.findings.map(({ id, type, start, end }) => ({ id, type, start, end })),
    }, ctrl.signal)
    feedback
      .then(result => {
        if (ctrl.signal.aborted) return
        detailFailure.current = null
        setDetailBatch({ audit: baseAudit, details: result.details })
        const completed = {
          type: 'highlightDetails', at: new Date().toISOString(), findings: result.details,
          model: result.model, responseId: result.responseId,
        }
        setDraft(d => ({ ...d, events: [...d.events, completed].slice(-2000) }))
      })
      .catch(error => {
        if (!ctrl.signal.aborted) {
          detailFailure.current = { audit: baseAudit, requestId: error.requestId }
          setDetailBatch({ audit: baseAudit, error: error.message })
        }
      })
    return () => ctrl.abort()
  }, [ready, staged, baseAudit, mode, task.number, detailRetry, frozen])
  function event(type, extra = {}) { return { type, at: new Date().toISOString(), ...extra } }
  function log(type, extra) { setDraft(d => ({ ...d, events: [...d.events, event(type, extra)].slice(-2000) })) }
  const submitted = Boolean(draft.submittedPrompt) && draft.submittedPrompt === draft.prompt
  async function submit() {
    if (!draft.prompt.trim() || submitting || submitted) return
    const id = crypto.randomUUID()
    const submittedAt = new Date().toISOString()
    setSubmitting(true)
    onBusy(true)
    setError('')
    try {
      await post('/api/submissions', { id, prompt: draft.prompt, taskNumber: task.number, condition, mode, submittedAt, firstEditAt: draft.firstEditAt, participant: '', trial: null, ratings: null, events: draft.events, audits: draft.audits })
      setDraft(d => ({ ...d, id, submittedAt, submittedPrompt: d.prompt, events: [...d.events, event('submit')].slice(-2000) }))
    } catch (e) { setError(e.message) }
    finally { setSubmitting(false); onBusy(false); setConfirming(false) }
  }
  function edit(value) {
    if (study) {
      carriedHighlights.current = { audit: baseAudit, prompt: value, findings: rebaseFindings(shownPrompt, value, findings) }
      study.draft.change(value)
    } else setDraft(d => ({ ...d, prompt: value, firstEditAt: d.firstEditAt || new Date().toISOString() }))
    auditFailure.current = null
    clearHover()
    setError('')
  }
  function scheduleHide() {
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => { setHover(null); hoverSeen.current = null }, 250)
  }
  function trackHover(event) {
    if (frozen || event.buttons) return
    const input = promptRef.current
    if (!input) return
    input.style.pointerEvents = 'none'
    const hit = document.elementFromPoint(event.clientX, event.clientY)
    input.style.pointerEvents = ''
    const mark = hit?.closest?.('[data-finding]')
    if (!mark) { scheduleHide(); return }
    window.clearTimeout(hideTimer.current)
    const group = (mark.dataset.finding || '').split(',').map(id => findings.find(item => String(item.id) === id)).filter(Boolean)
    if (!group.length) return
    const key = group.map(item => item.id).join(',')
    if (hoverSeen.current !== key) {
      hoverSeen.current = key
      if (study) study.log('feedback_opened', { findingIds: key, requestId: baseAudit?.requestId })
      else log('highlightHover', { findingId: key })
    }
    const rect = Array.from(mark.getClientRects()).find(part => event.clientY >= part.top && event.clientY <= part.bottom)
      || mark.getBoundingClientRect()
    const width = Math.min(320, window.innerWidth - 24)
    let left = rect.left
    if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12
    if (left < 12) left = 12
    const arrow = Math.min(width - 18, Math.max(18, rect.left + rect.width / 2 - left))
    const below = rect.bottom + 14
    const above = below + 220 > window.innerHeight
    setHover(prev => prev?.key === key ? prev : { key, findings: group, left, top: above ? rect.top - 14 : below, above, arrow })
  }
  const parts = segmentsFor(shownPrompt, findings)
  const currentDetails = detailBatch?.audit === baseAudit ? detailBatch : null
  const tooltipFindings = staged
    ? hover?.findings.map(finding => {
      const detail = currentDetails?.details?.find(item => item.id === finding.id)
      return { ...finding, ...detail }
    })
    : hover?.findings
  if (!ready) return <section className="card editor-card" role="status">Restoring draft…</section>
  return <section className="card editor-card">
    <div className="editor-heading"><h2>Write your prompt here</h2></div>
    {storageError && <p className="banner error" role="alert">{storageError}</p>}
    <div className={`prompt-shell${study ? ' study-sensitive' : ''}`} onMouseMove={trackHover} onMouseLeave={scheduleHide}>
      <div className="prompt-backdrop" aria-hidden="true">{parts.map(part => { if (!part.text) return null; if (!part.findings.length) return <span key={part.start}>{part.text}</span>; const ids = part.findings.map(item => item.id); const active = hover?.findings?.some(item => ids.includes(item.id)); return <mark className={`lint-mark${active ? ' active' : ''}`} data-finding={ids.join(',')} key={part.start}>{part.text}</mark> })}{shownPrompt.endsWith('\n') ? '\n' : ''}{!shownPrompt && <span className="prompt-placeholder">Describe the feature and the decisions that matter…</span>}</div>
      <textarea ref={promptRef} className="prompt-input" aria-label="Implementation prompt" value={shownPrompt} maxLength={20000}
        readOnly={frozen} onBlur={() => { if (study && !frozen) study.draft.persist().catch(() => {}) }}
        onChange={e => edit(e.target.value)} spellCheck="false" placeholder="Describe the feature and the decisions that matter…" />
      {checking && <span className="spinner prompt-spinner" role="status" aria-label="Checking your prompt" />}
    </div>
    {study ? <StudyFinish eligible={shownPrompt} frozen={frozen} onSubmit={study.onSubmit} log={study.log} /> : <>
      <div className="actions"><button className="primary" type="button" disabled={!draft.prompt.trim() || submitting || submitted} onClick={() => setConfirming(true)}>{submitting ? 'Submitting…' : submitted ? 'Submitted' : 'Submit prompt'}</button></div>
      <ConfirmSubmit open={confirming} busy={submitting} onCancel={() => { if (!submitting) setConfirming(false) }} onConfirm={submit} />
    </>}
    {error && <p className="banner error" role="alert">{error} {study && !frozen && auditFailure.current?.version === promptVersion &&
      <button type="button" onClick={() => {
        study.log('feedback_retry_clicked', { requestId: auditFailure.current?.requestId })
        auditNow(shownPrompt, 'retry', auditFailure.current?.requestId)
      }}>Retry</button>}</p>}
    {hover && !frozen && <div className={`lint-card${hover.above ? ' above' : ''}${study ? ' study-sensitive' : ''}`} role="tooltip" style={{ left: hover.left, top: hover.top, '--arrow': `${hover.arrow}px` }} onMouseEnter={() => window.clearTimeout(hideTimer.current)} onMouseLeave={() => { setHover(null); hoverSeen.current = null }}>
      {staged && <FeedbackGroups findings={tooltipFindings} />}
      {staged && !currentDetails && <p className="lint-feedback-status" role="status">Loading feedback…</p>}
      {currentDetails?.error && <div className="lint-feedback-status"><p>{currentDetails.error}</p><button type="button" onClick={() => {
        setDetailBatch(null)
        setDetailRetry(count => count + 1)
      }}>Retry</button></div>}
      {!staged && tooltipFindings?.map(item => <div key={item.id}>
        {item.topic && <p className="topic">{item.topic}</p>}
        <p>{item.question}</p>
      </div>)}
    </div>}
  </section>
}
