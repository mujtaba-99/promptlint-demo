'use client'
import { useEffect, useRef, useState } from 'react'
import { post, rebaseFindings, segmentsFor } from './client-utils.js'
import ConfirmSubmit from './ConfirmSubmit.jsx'

const pauseMs = 200
const issueLabels = { ambiguity: 'Ambiguity', incompleteness: 'Incompleteness', inconsistency: 'Inconsistency' }
function underlined(prompt, findings) {
  return findings.filter(item => Number.isInteger(item.start) && item.end > item.start && item.start >= 0 && item.end <= prompt.length)
}

export default function Workspace({ storageKey, task, condition, mode, onBusy }) {
  const [draft, setDraft] = useState({ prompt: task.starterPrompt, events: [], audits: [], firstEditAt: null, submittedAt: null, id: null, ratings: {}, saved: null })
  const [ready, setReady] = useState(false)
  const [checking, setChecking] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [storageError, setStorageError] = useState('')
  const [hover, setHover] = useState(null)
  const [detailBatch, setDetailBatch] = useState(null)
  const [detailRetry, setDetailRetry] = useState(0)
  const [browse, setBrowse] = useState(null)
  const controller = useRef(null)
  const promptRef = useRef(null)
  const hideTimer = useRef(0)
  const hoverSeen = useRef(null)
  useEffect(() => {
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
    if (!ready) return
    try { localStorage.setItem(storageKey, JSON.stringify(draft)); setStorageError('') }
    catch { setStorageError('Browser storage is unavailable or full. Export your session before leaving.') }
  }, [draft, ready, storageKey])
  useEffect(() => { onBusy(false); return () => onBusy(false) }, [onBusy])
  const staged = condition === 'promptlint' && mode === 'live'
  const auditRevision = staged ? 8 : 4
  const currentAudit = [...draft.audits].reverse().find(item => item.prompt === draft.prompt && item.revision === auditRevision) || null
  const baseAudit = currentAudit || [...draft.audits].reverse().find(item => typeof item.prompt === 'string' && (!staged || item.revision === auditRevision))
  const liveFindings = currentAudit ? currentAudit.findings : baseAudit ? rebaseFindings(baseAudit.prompt, draft.prompt, baseAudit.findings) : []
  const manual = condition === 'manual'
  const snapshots = manual ? draft.audits.filter(item => item && item.revision === auditRevision && typeof item.prompt === 'string') : []
  const latestSnapshot = snapshots[snapshots.length - 1]
  const steps = !latestSnapshot ? [] : [...snapshots, ...(latestSnapshot.prompt === draft.prompt ? [] : [{ prompt: draft.prompt, findings: liveFindings }])]
  const showHistory = steps.length > 1
  const historyIndex = !showHistory ? 0 : browse == null ? steps.length - 1 : Math.max(0, Math.min(browse, steps.length - 1))
  const viewingPast = showHistory && historyIndex < steps.length - 1
  const shownPrompt = showHistory ? steps[historyIndex].prompt : draft.prompt
  const findings = underlined(shownPrompt, showHistory ? steps[historyIndex].findings || [] : liveFindings)
  function clearHover() {
    hoverSeen.current = null
    setHover(null)
  }
  function auditNow(prompt, source) {
    controller.current?.abort()
    const ctrl = new AbortController()
    controller.current = ctrl
    setChecking(true)
    setError('')
    const at = new Date().toISOString()
    setDraft(d => ({ ...d, events: [...d.events, { type: 'auditPress', at, source }].slice(-2000) }))
    const request = { prompt, taskNumber: task.number, mode, ...(staged ? { stage: 'highlights' } : {}) }
    post('/api/audit', request, ctrl.signal)
      .then(result => {
        if (ctrl.signal.aborted) return
        if (staged) clearHover()
        setBrowse(null)
        setDraft(d => ({
          ...d,
          audits: [...d.audits, { ...result, prompt, revision: auditRevision, at: new Date().toISOString() }],
          events: [...d.events, { type: 'auditComplete', at: new Date().toISOString(), count: result.findings.length }].slice(-2000),
        }))
      })
      .catch(e => {
        if (e.name === 'AbortError') return
        setError(e.message)
        setDraft(d => ({ ...d, events: [...d.events, { type: 'auditError', at: new Date().toISOString(), message: e.message }].slice(-2000) }))
      })
      .finally(() => { if (controller.current === ctrl) { controller.current = null; setChecking(false) } })
  }
  useEffect(() => {
    if (!ready || manual) return undefined
    const prompt = draft.prompt
    if (!prompt.trim() || draft.audits.some(item => item.prompt === prompt && item.revision === auditRevision)) return undefined
    let cancelled = false
    const timer = setTimeout(() => { if (!cancelled) auditNow(prompt, 'debounce') }, pauseMs)
    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.current?.abort()
      controller.current = null
      setChecking(false)
    }
  }, [ready, manual, draft.prompt, draft.audits, mode, task.number, auditRevision])
  useEffect(() => {
    if (!ready || !staged || !currentAudit?.findings.length) return
    const ctrl = new AbortController()
    post('/api/audit', {
      stage: 'details', prompt: currentAudit.prompt, taskNumber: task.number, mode,
      findings: currentAudit.findings.map(({ id, type, start, end }) => ({ id, type, start, end })),
    }, ctrl.signal)
      .then(result => {
        if (ctrl.signal.aborted) return
        setDetailBatch({ audit: currentAudit, details: result.details })
        const completed = {
          type: 'highlightDetails', at: new Date().toISOString(), findings: result.details,
          model: result.model, responseId: result.responseId,
        }
        setDraft(d => ({ ...d, events: [...d.events, completed].slice(-2000) }))
      })
      .catch(error => {
        if (!ctrl.signal.aborted) setDetailBatch({ audit: currentAudit, error: error.message })
      })
    return () => ctrl.abort()
  }, [ready, staged, currentAudit, mode, task.number, detailRetry])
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
    setDraft(d => ({ ...d, prompt: value, firstEditAt: d.firstEditAt || new Date().toISOString() }))
    clearHover()
    setError('')
  }
  function scheduleHide() {
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => { setHover(null); hoverSeen.current = null }, 250)
  }
  function trackHover(event) {
    if (event.buttons) return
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
    if (hoverSeen.current !== key) { hoverSeen.current = key; log('highlightHover', { findingId: key }) }
    const rect = mark.getBoundingClientRect()
    const width = Math.min(320, window.innerWidth - 24)
    let left = rect.left
    if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12
    if (left < 12) left = 12
    const arrow = Math.min(width - 18, Math.max(18, rect.left + rect.width / 2 - left))
    const below = rect.bottom + 14
    const above = below + 220 > window.innerHeight
    const place = `${key}:${Math.round(rect.left)}:${Math.round(rect.top)}`
    setHover(prev => prev?.place === place ? prev : { place, findings: group, left, top: above ? rect.top - 14 : below, above, arrow })
  }
  function showStep(next) {
    setHover(null)
    setBrowse(next >= steps.length - 1 ? null : next)
  }
  const unchanged = snapshots.some(item => item.prompt === shownPrompt)
  const parts = segmentsFor(shownPrompt, findings)
  const currentDetails = detailBatch?.audit === currentAudit ? detailBatch : null
  const tooltipFindings = staged
    ? hover?.findings.map(finding => {
      const detail = currentDetails?.details?.find(item => item.id === finding.id)
      return { ...finding, ...detail }
    })
    : hover?.findings
  const tooltipGroups = staged ? Object.entries(issueLabels).flatMap(([type, label]) => {
    const items = tooltipFindings?.filter(item => item.type === type)
    return items?.length ? [{ type, label, items }] : []
  }) : []
  if (!ready) return <section className="card editor-card" role="status">Restoring draft…</section>
  return <section className="card editor-card">
    <div className="editor-heading"><h2>Write your prompt here</h2></div>
    {storageError && <p className="banner error" role="alert">{storageError}</p>}
    <div className="prompt-shell" onMouseMove={trackHover} onMouseLeave={scheduleHide}>
      <div className="prompt-backdrop" aria-hidden="true">{parts.map(part => { if (!part.text) return null; if (!part.findings.length) return <span key={part.start}>{part.text}</span>; const ids = part.findings.map(item => item.id); const active = hover?.findings?.some(item => ids.includes(item.id)); return <mark className={`lint-mark${active ? ' active' : ''}`} data-finding={ids.join(',')} key={part.start}>{part.text}</mark> })}{shownPrompt.endsWith('\n') ? '\n' : ''}{!shownPrompt && <span className="prompt-placeholder">Describe the feature and the decisions that matter…</span>}</div>
      <textarea ref={promptRef} className="prompt-input" aria-label="Implementation prompt" value={shownPrompt} maxLength={20000} readOnly={viewingPast} onChange={e => edit(e.target.value)} spellCheck="false" placeholder="Describe the feature and the decisions that matter…" />
      {checking && !viewingPast && <span className="spinner prompt-spinner" role="status" aria-label="Checking your prompt" />}
    </div>
    <div className="actions">{manual && <span className="audit-wrap">{unchanged && !checking && <span className="audit-tip" role="tooltip">This text is the same. Type new text to audit.</span>}<button className="audit" type="button" disabled={!shownPrompt.trim() || checking || unchanged} onClick={() => auditNow(shownPrompt, 'button')}>{checking ? 'Auditing…' : 'Audit prompt'}</button></span>}<button type="button" disabled={!draft.prompt.trim() || submitting || submitted || viewingPast} onClick={() => setConfirming(true)}>{submitting ? 'Submitting…' : submitted ? 'Submitted' : 'Submit prompt'}</button>{showHistory && <span className="history-nav"><button type="button" aria-label="Previous prompt" disabled={historyIndex <= 0} onClick={() => showStep(historyIndex - 1)}>←</button><button type="button" aria-label="Next prompt" disabled={historyIndex >= steps.length - 1} onClick={() => showStep(historyIndex + 1)}>→</button></span>}</div>
    <ConfirmSubmit open={confirming} busy={submitting} onCancel={() => { if (!submitting) setConfirming(false) }} onConfirm={submit} />
    {error && <p className="banner error" role="alert">{error}</p>}
    {hover && <div className={`lint-card${hover.above ? ' above' : ''}`} role="tooltip" style={{ left: hover.left, top: hover.top, '--arrow': `${hover.arrow}px` }} onMouseEnter={() => window.clearTimeout(hideTimer.current)} onMouseLeave={() => { setHover(null); hoverSeen.current = null }}>
      {tooltipGroups.map(({ type, label, items }) => <div className="lint-category" key={type}>
        <h3 className="lint-category-heading">{label}</h3>
        {currentDetails?.details && items.map(item => <div className="lint-finding" key={item.id}>
          {item.topic && <p className="topic">{item.topic}</p>}
          <p>{item.question}</p>
        </div>)}
      </div>)}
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
