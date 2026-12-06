'use client'
import { useEffect, useRef, useState } from 'react'
import Workspace from './Workspace.jsx'
import BaselineChat from './BaselineChat.jsx'
import TaskScene from './TaskScene.jsx'

export default function App({ initialCondition = 'promptlint' }) {
  const [config, setConfig] = useState(null)
  const [error, setError] = useState('')
  const [taskNumber, setTaskNumber] = useState(4)
  const [condition, setCondition] = useState(initialCondition)
  const [busy, setBusy] = useState(false)
  const [queryReady, setQueryReady] = useState(false)
  const queryRead = useRef(false)
  async function loadConfig() {
    setError('')
    try {
      const response = await fetch('/api/config')
      if (!response.ok) throw new Error('Could not load task configuration.')
      setConfig(await response.json())
    } catch (e) { setError(e.message) }
  }
  useEffect(() => {
    loadConfig()
    const refresh = () => loadConfig()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  useEffect(() => {
    if (!config || queryRead.current) return
    queryRead.current = true
    const q = new URLSearchParams(window.location.search)
    const task = Number(q.get('task'))
    if (config.tasks.some(item => item.number === task)) setTaskNumber(task)
    const nextCondition = q.get('condition')
    if (nextCondition === 'promptlint' || nextCondition === 'baseline' || nextCondition === 'manual') setCondition(nextCondition)
    setQueryReady(true)
  }, [config])
  const task = config?.tasks.find(item => item.number === taskNumber)
  const sessionKey = `sandbox-practice-${taskNumber}-${condition}-live`
  useEffect(() => {
    if (!queryReady) return
    const q = new URLSearchParams()
    q.set('task', String(taskNumber))
    q.set('condition', condition)
    const next = `${window.location.pathname}?${q.toString()}`
    if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next)
  }, [queryReady, taskNumber, condition])
  return <div className="app-shell">
    {error && <div className="banner error" role="alert">{error} <button onClick={loadConfig}>Retry</button></div>}
    {!config ? <p className="loading" role="status">Loading PromptLint…</p> : <>
      <section className="toolbar" aria-label="Workspace settings">
        <label>Task<select value={taskNumber} disabled={busy} onChange={e => setTaskNumber(Number(e.target.value))}>{config.tasks.map(t => <option key={t.number} value={t.number}>{t.group === 'recorded' ? 'Recorded · ' : t.group === 'written' ? 'New · ' : 'Practice · '}{t.name}</option>)}</select></label>
        <label>Feedback<select value={condition} disabled={busy} onChange={e => setCondition(e.target.value)}><option value="promptlint">PromptLint · inline</option><option value="manual">PromptLint · button</option><option value="baseline">Baseline · chat</option></select></label>
        <span className="local-label">Drafts saved on this browser</span>
      </section>
      {!config.configured && <p className="banner">Add <code>OPENAI_API_KEY</code> to <code>.env</code>, restart Next.js, and refresh.</p>}
      <main className="workspace-grid"><TaskScene key={task.number} task={task} />{condition === 'baseline' ? <BaselineChat key={sessionKey} storageKey={`promptlint:v1:${sessionKey}`} task={task} condition={condition} mode="live" onBusy={setBusy} /> : <Workspace key={sessionKey} storageKey={`promptlint:v1:${sessionKey}`} task={task} condition={condition} mode="live" onBusy={setBusy} />}</main>
    </>}
  </div>
}
