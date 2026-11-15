'use client'
import { useEffect, useRef, useState } from 'react'
import { download, post, segmentsFor, severity } from './client-utils.js'

const ratingLabels = { mentalDemand: 'Mental demand', effort: 'Effort', frustration: 'Frustration', satisfaction: 'Satisfaction' }
const rank = { red: 0, orange: 1, yellow: 2 }

export default function Workspace({ storageKey, task, condition, mode, participant, trial, configured, onBusy }) {
  const [draft, setDraft] = useState({ prompt: task.starterPrompt, events: [], audits: [], firstEditAt: null, submittedAt: null, id: null, ratings: {}, saved: null })
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [storageError, setStorageError] = useState('')
  const [review, setReview] = useState(false)
  const [selected, setSelected] = useState(null)
  const [samples, setSamples] = useState([])
  const [sampleCount, setSampleCount] = useState(1)
  const controller = useRef(null)
  const stop = useRef(false)
  const promptRef = useRef(null)
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null')
      if (saved && typeof saved.prompt === 'string' && Array.isArray(saved.events) && Array.isArray(saved.audits) && saved.ratings) setDraft(saved)
    } catch { setStorageError('Could not restore the saved draft. Export your session to keep a copy.') }
    setReady(true)
    return () => { controller.current?.abort(); stop.current = true }
  }, [storageKey])
  useEffect(() => {
    if (!ready) return
    try { localStorage.setItem(storageKey, JSON.stringify(draft)); setStorageError('') }
    catch { setStorageError('Browser storage is unavailable or full. Export your session before leaving.') }
  }, [draft, ready, storageKey])
  useEffect(() => { onBusy(Boolean(busy)); return () => onBusy(false) }, [busy, onBusy])
  useEffect(() => {
    if (!draft.saved?.id) return
    let active = true
    post('/api/generations', { submissionId: draft.saved.id }).then(result => { if (active) setSamples(result) }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [draft.saved?.id])
  const latest = draft.audits.at(-1)
  const currentAudit = latest?.prompt === draft.prompt ? latest : null
  const findings = currentAudit?.findings || []
  const locked = Boolean(draft.submittedAt)
  const counts = Object.fromEntries(Object.keys(severity).map(key => [key, findings.filter(f => f.severity === key).length]))
  function event(type, extra = {}) { return { type, at: new Date().toISOString(), ...extra } }
  function log(type, extra) { setDraft(d => ({ ...d, events: [...d.events, event(type, extra)].slice(-2000) })) }
  function edit(value) {
    setDraft(d => ({ ...d, prompt: value, firstEditAt: d.firstEditAt || new Date().toISOString() }))
    setSelected(null); setError('')
  }
  async function audit() {
    setError(''); setSelected(null); setBusy('Auditing your prompt…')
    controller.current = new AbortController()
    const prompt = draft.prompt
    log('auditPress', { prompt })
    try {
      const result = await post('/api/audit', { prompt, taskNumber: task.number, mode }, controller.current.signal)
      setDraft(d => ({ ...d, audits: [...d.audits, { ...result, prompt, at: new Date().toISOString() }], events: [...d.events, event('auditComplete', { count: result.findings.length })] }))
      setReview(condition === 'promptlint')
    } catch (e) {
      if (e.name !== 'AbortError') { setError(e.message); log('auditError', { message: e.message }) }
      else log('auditCancelled')
    } finally { setBusy('') }
  }
  function inspect(f, source = 'highlightHover') {
    if (selected?.id !== f.id) log(source, { findingId: f.id })
    setSelected(f)
  }
  function submit() {
    setSelected(null); setReview(false); setError('')
    setDraft(d => ({ ...d, submittedAt: new Date().toISOString(), id: crypto.randomUUID(), events: [...d.events, event('submit', { audited: Boolean(currentAudit), openFindings: currentAudit ? findings.length : null })] }))
  }
  async function save() {
    setBusy('Saving submission…'); setError('')
    try {
      const result = await post('/api/submissions', { ...draft, taskNumber: task.number, condition, mode, participant, trial })
      setDraft(d => ({ ...d, saved: result }))
    } catch (e) { setError(e.message) }
    finally { setBusy('') }
  }
  async function generate() {
    setError(''); stop.current = false
    for (let i = 0; i < sampleCount && !stop.current; i++) {
      setBusy(`Generating sample ${i + 1} of ${sampleCount}…`)
      try {
        const sample = await post('/api/generate', { submissionId: draft.id })
        setSamples(s => [...s, sample])
      } catch (e) { setError(e.message); break }
    }
    setBusy('')
  }
  function exportSession() { download(`promptlint-${draft.id || task.id}.json`, { ...draft, taskNumber: task.number, condition, mode, participant, trial, samples }) }
  if (!ready) return <section className="card editor-card" role="status">Restoring draft…</section>
  return <section className="card editor-card">
    <div className="editor-heading"><div><p className="eyebrow">{condition === 'baseline' ? 'Baseline · list feedback' : 'PromptLint · inline feedback'}</p><h2>Your implementation prompt</h2></div><span className="badge">{mode === 'live' ? 'Live model' : 'Scripted'}</span></div>
    <p className="editor-intro">Make your decisions explicit before the model makes them for you.</p>
    {storageError && <p className="banner error" role="alert">{storageError}</p>}
    <div className="legend">{Object.entries(severity).map(([key, label]) => <span className={`severity ${key}`} key={key}><i />{label}{currentAudit ? ` · ${counts[key]}` : ''}</span>)}<span className="character-count">{draft.prompt.length.toLocaleString()} / 20,000</span></div>
    {review && currentAudit && condition === 'promptlint' && !locked ? <><div className="annotated-prompt" aria-label="Audited implementation prompt">{segmentsFor(draft.prompt, findings).map(part => part.findings.length ? <mark className={part.findings.slice().sort((a, b) => rank[a.severity] - rank[b.severity])[0].severity} key={part.start} tabIndex={0} onMouseEnter={() => inspect(part.findings[0])} onFocus={() => inspect(part.findings[0], 'highlightFocus')} onClick={() => inspect(part.findings[0], 'highlightClick')} aria-label={`${part.text}: ${part.findings.map(f => severity[f.severity]).join(', ')}. Show clarification.`}>{part.text}</mark> : <span key={part.start}>{part.text}</span>)}</div><p className="caption">Hover, focus, or click a highlight to inspect it. Select “Edit prompt” to revise.</p></> : <textarea ref={promptRef} aria-label="Implementation prompt" value={draft.prompt} maxLength={20000} onChange={e => edit(e.target.value)} disabled={Boolean(busy) || locked} spellCheck="false" placeholder="Describe the feature and the decisions that matter…" />}
    {busy && <p className="busy" role="status"><span className="spinner" />{busy}{busy.startsWith('Auditing') && <button onClick={() => controller.current?.abort()}>Cancel</button>}{busy.startsWith('Generating') && <button onClick={() => { stop.current = true }}>Stop after this sample</button>}</p>}
    {error && <p className="banner error" role="alert">{error}</p>}
    {!locked && <div className="actions"><button className="primary" onClick={audit} disabled={Boolean(busy) || !draft.prompt.trim() || (mode === 'live' && !configured)}>✧ {draft.audits.length ? 'Re-audit prompt' : 'Audit prompt'}</button>{review && <button onClick={() => { setReview(false); setSelected(null); log('editPrompt') }}>Edit prompt</button>}<button onClick={submit} disabled={Boolean(busy) || !draft.prompt.trim()}>Submit prompt</button><button className="text-button" onClick={exportSession}>Export session</button></div>}
    {!locked && currentAudit && <div className="audit-summary" role="status"><strong>{findings.length ? `${findings.length} open ${findings.length === 1 ? 'decision' : 'decisions'}` : 'No open decisions found'}</strong><span>{mode === 'live' ? currentAudit.model : 'Scripted phrase checks'} · Audit {draft.audits.length}</span><p>{findings.length ? 'Decide what matters for your feature, then revise and audit again.' : 'An audit is feedback, not a guarantee of complete requirements.'}</p></div>}
    {!locked && !currentAudit && draft.audits.length > 0 && <p className="caption">Your prompt has changed. Re-audit to refresh feedback.</p>}
    {!locked && selected && condition === 'promptlint' && <section className={`clarification ${selected.severity}`} aria-label="Selected clarification"><div className="section-heading"><span className={`severity ${selected.severity}`}>{severity[selected.severity]} · {selected.type}</span><button aria-label="Close clarification" onClick={() => setSelected(null)}>×</button></div><h3>The model’s possible assumption</h3><p>{selected.assumption}</p><h3>Question to resolve</h3><p>{selected.question}</p><button onClick={() => { setReview(false); setSelected(null); setTimeout(() => promptRef.current?.focus(), 0) }}>Edit prompt to answer</button></section>}
    {!locked && findings.length > 0 && <div className="finding-list"><h3>{condition === 'baseline' ? 'Flagged phrases' : 'All findings'}</h3>{[...findings].sort((a, b) => rank[a.severity] - rank[b.severity]).map(f => <div key={f.id} className={`finding-row ${f.severity}`}><span className={`severity ${f.severity}`}>{severity[f.severity]}</span>{condition === 'baseline' ? <span>{f.excerpt || 'Missing requirement'}</span> : <button className="finding-select" onClick={() => inspect(f, 'findingSelect')}>{f.excerpt || 'Missing requirement'}<small>{f.type} · View assumption and question</small></button>}</div>)}</div>}
    {locked && !draft.saved && <section className="survey"><p className="eyebrow">Prompt submitted · trial ended</p><h3>How did that feel?</h3><p>Rate each item from 0 (very low) to 100 (very high). These ratings are saved with your final prompt.</p>{Object.entries(ratingLabels).map(([key, label]) => <label key={key}>{label}<input type="number" min="0" max="100" step="1" required value={draft.ratings[key] ?? ''} onChange={e => setDraft(d => ({ ...d, ratings: { ...d.ratings, [key]: e.target.value === '' ? null : Number(e.target.value) } }))} /></label>)}<div className="actions"><button className="primary" disabled={Boolean(busy) || !Object.keys(ratingLabels).every(k => Number.isInteger(draft.ratings[k]) && draft.ratings[k] >= 0 && draft.ratings[k] <= 100)} onClick={save}>Save submission & ratings</button><button onClick={exportSession}>Export session</button></div></section>}
    {draft.saved && <section className="submission-result"><p className="success" role="status">✓ Submission and ratings saved locally.</p><p className="caption">Submission {draft.id}. Your final prompt is locked so generation uses exactly this version.</p><div className="actions"><button onClick={exportSession}>Download session JSON</button><button onClick={() => download(`${task.id}-prompt.txt`, draft.prompt, 'text/plain')}>Download prompt</button></div>{task.number !== 0 && <><h3>Generate from your final prompt</h3><p>Generate one implementation or ten independent samples for evaluation. Each sample makes a separate OpenAI request.</p><div className="actions"><label>Samples<select value={sampleCount} disabled={Boolean(busy)} onChange={e => setSampleCount(Number(e.target.value))}><option value={1}>1 sample</option><option value={10}>10 samples</option></select></label><button className="primary" disabled={Boolean(busy) || !configured} onClick={generate}>Generate code</button></div><p className="caption">Generated code is saved for review and download. It is not executed by PromptLint; behavioral consistency requires running the study tests separately.</p></>}{samples.map((sample, i) => <details key={sample.id}><summary>Sample {i + 1} · {sample.model}</summary><button onClick={() => download(`${task.id}-${sample.id}.mjs`, sample.text, 'text/javascript')}>Download code</button><pre><code>{sample.text}</code></pre></details>)}</section>}
    {draft.audits.length > 0 && <details className="history"><summary>Audit history · {draft.audits.length} {draft.audits.length === 1 ? 'run' : 'runs'}</summary>{draft.audits.map((a, i) => <div key={i}><strong>Audit {i + 1}</strong><span>{a.findings.length} findings · {a.model || 'Scripted'} · {new Date(a.at).toLocaleTimeString()}</span></div>)}</details>}
  </section>
}
