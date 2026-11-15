'use client'
import { useEffect, useState } from 'react'
import Workspace from './Workspace.jsx'
import TaskScene from './TaskScene.jsx'

export default function App({ initialCondition = 'promptlint' }) {
  const [config, setConfig] = useState(null)
  const [error, setError] = useState('')
  const [taskNumber, setTaskNumber] = useState(1)
  const [condition, setCondition] = useState(initialCondition)
  const [mode, setMode] = useState('live')
  const [participant, setParticipant] = useState('')
  const [trial, setTrial] = useState('practice')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  async function loadConfig() {
    setError('')
    try {
      const response = await fetch('/api/config')
      if (!response.ok) throw new Error('Could not load task configuration.')
      setConfig(await response.json())
    } catch (e) { setError(e.message) }
  }
  useEffect(() => { loadConfig() }, [])
  const assignment = config?.assignments.find(row => row.participant === participant)
  const selectedTrial = assignment?.trials[trial === 'practice' ? 0 : Number(trial)]
  const effectiveCondition = assignment ? selectedTrial.condition : condition
  const effectiveTask = assignment ? trial === 'practice' ? 0 : selectedTrial.task : taskNumber
  const task = config?.tasks.find(item => item.number === effectiveTask)
  const sessionKey = `${participant || 'sandbox'}-${trial}-${effectiveTask}-${effectiveCondition}-${mode}`
  return <div className="app-shell">
    <header className="app-header"><div className="brand"><span className="brand-icon" aria-hidden="true">P<span>✓</span></span><div><h1>PromptLint</h1><p>Clarify before you build.</p></div></div><div className="connection"><span className={`status-dot ${config?.configured ? 'online' : ''}`} />{config ? config.configured ? `OpenAI · ${config.model}` : 'OpenAI key not configured' : 'Connecting…'}<button className="text-button" onClick={loadConfig} disabled={busy}>Refresh</button></div></header>
    {error && <div className="banner error" role="alert">{error} <button onClick={loadConfig}>Retry</button></div>}
    {!config ? <p className="loading" role="status">Loading PromptLint…</p> : <>
      <section className="toolbar" aria-label="Workspace settings">
        <label>Session<select value={participant} disabled={busy} onChange={e => { setParticipant(e.target.value); setTrial('practice'); setConsent(false) }}><option value="">Explore freely</option>{config.assignments.map(row => <option key={row.participant} value={row.participant}>Study · {row.participant}</option>)}</select></label>
        {assignment ? <label>Trial<select value={trial} disabled={busy} onChange={e => setTrial(e.target.value)}><option value="practice">Practice · Profile bio</option>{assignment.trials.map((t, i) => <option key={i} value={String(i)}>Trial {i + 1} · Task {t.task} · {t.condition}</option>)}</select></label> : <><label>Task<select value={taskNumber} disabled={busy} onChange={e => setTaskNumber(Number(e.target.value))}>{config.tasks.map(t => <option key={t.number} value={t.number}>{t.number ? `${t.number}. ` : 'Practice · '}{t.name}</option>)}</select></label><label>Feedback<select value={condition} disabled={busy} onChange={e => setCondition(e.target.value)}><option value="promptlint">PromptLint · inline</option><option value="baseline">Baseline · list</option></select></label></>}
        <label>Audit engine<select value={mode} disabled={busy} onChange={e => setMode(e.target.value)}><option value="live">Live OpenAI</option><option value="scripted">Scripted study audit</option></select></label><span className="local-label">Drafts saved on this browser</span>
      </section>
      {mode === 'live' && !config.configured && <p className="banner">Add <code>OPENAI_API_KEY</code> to <code>.env</code>, restart Next.js, and refresh. Scripted study audits work without a key.</p>}
      {assignment && !consent ? <section className="consent card"><p className="eyebrow">Study session · {participant}</p><h2>Before you begin</h2><p>This session records prompts, audit results, interactions, timing, and workload ratings locally. Live mode sends prompts and visible task context to OpenAI. Use a participant code and leave personal information out of your prompts.</p><p>Participation is voluntary. Complete the researcher's approved consent procedure before starting. A two-minute practice is followed by your two assigned trials.</p><button className="primary" onClick={() => setConsent(true)}>Consent recorded by researcher · begin</button></section> : <main className="workspace-grid"><TaskScene key={task.number} task={task} /><Workspace key={sessionKey} storageKey={`promptlint:v1:${sessionKey}`} task={task} condition={effectiveCondition} mode={mode} participant={participant} trial={assignment ? trial : null} configured={config.configured} onBusy={setBusy} /></main>}
      <footer>PromptLint research workspace <span>Ambiguity · Incompleteness · Inconsistency</span></footer>
    </>}
  </div>
}
