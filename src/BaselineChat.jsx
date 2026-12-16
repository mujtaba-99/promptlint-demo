'use client'
import { useEffect, useRef, useState } from 'react'
import { post } from './client-utils.js'
import ConfirmSubmit from './ConfirmSubmit.jsx'
import FeedbackGroups from './FeedbackGroups.jsx'
import StudyFinish from './study/StudyFinish.jsx'
import { readStudyChat } from './study/transport.js'

function ChatText({ text }) {
  let shownQuote = ''
  return text.split('\n\n').map((block, index) => {
    const lines = block.split('\n').filter(line => {
      if (!(line.startsWith('[[') && line.endsWith(']]'))) return true
      const quote = line.slice(2, -2)
      if (quote === shownQuote) return false
      shownQuote = quote
      return true
    })
    return <div key={index} className="chat-finding">{lines.map((line, lineIndex) => {
      if (line.startsWith('[[') && line.endsWith(']]')) return <p key={lineIndex} className="lint-quote">“{line.slice(2, -2)}”</p>
      if (line.startsWith('{{') && line.endsWith('}}')) return <p key={lineIndex} className="topic">{line.slice(2, -2)}</p>
      const previous = lines[lineIndex - 1] || ''
      if (previous.startsWith('[[') && previous.endsWith(']]') && lines[lineIndex + 1]) return <p key={lineIndex} className="topic">{line}</p>
      return <p key={lineIndex} className="chat-question">{line}</p>
    })}</div>
  })
}

function restoredChat(rows) {
  return rows.flatMap(row => [
    { id: row.id, role: 'user', text: row.content, persisted: true },
    { id: row.id + ':answer', messageId: row.id, role: 'assistant', ...row.feedback,
      text: row.feedback?.text || '', requestId: row.requestId,
      error: row.status === 'failed' ? row.error || 'Feedback could not be loaded. Try again.' : null },
  ])
}

export default function BaselineChat({ storageKey, task, condition, mode, onBusy, study }) {
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const keepDraft = !study || study.chatDraftSubmission
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [submittedPrompt, setSubmittedPrompt] = useState('')
  const logRef = useRef(null)
  const controller = useRef(null)
  const studyRef = useRef(study)
  studyRef.current = study
  useEffect(() => {
    if (studyRef.current) {
      setMessages(restoredChat(studyRef.current.attempt.messages))
      setReady(true)
      return () => controller.current?.abort()
    }
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null')
      if (saved && Array.isArray(saved.messages)) {
        setMessages(saved.messages)
        setSubmittedPrompt(saved.submittedPrompt || '')
        setDraft(saved.draft ?? [...saved.messages].reverse().find(item => item.role === 'user')?.text ?? '')
      }
    } catch { setError('Could not restore this chat.') }
    setReady(true)
    return () => controller.current?.abort()
  }, [storageKey])
  useEffect(() => {
    if (!ready || studyRef.current) return
    try { localStorage.setItem(storageKey, JSON.stringify({ messages, draft, submittedPrompt })) } catch { setError('Browser storage is unavailable or full.') }
  }, [messages, draft, submittedPrompt, ready, storageKey])
  const savedMessages = study?.attempt.messages
  const savedSignature = savedMessages ? JSON.stringify(savedMessages) : null
  useEffect(() => {
    if (savedSignature === null || sending) return
    const restored = restoredChat(JSON.parse(savedSignature))
    setMessages(items => {
      const byId = new Map(restored.map(item => [item.id, item]))
      for (const item of items) {
        const saved = byId.get(item.id)
        const stillSaving = saved?.role === 'assistant' && !saved.findings?.length && !saved.text && !saved.error
        if (!saved || stillSaving) byId.set(item.id, item)
      }
      return [...byId.values()]
    })
  }, [savedSignature, sending])
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight }, [messages])
  const latestMessage = [...messages].reverse().find(item => item.role === 'user')
  const eligible = latestMessage?.persisted ? latestMessage : null
  const composer = study ? study.draft.value : draft
  const submitted = Boolean(submittedPrompt) && submittedPrompt === composer
  const frozen = Boolean(study?.frozen)
  async function sendStudy(previous) {
    const prompt = previous ? messages.find(item => item.id === previous.messageId)?.text : study.draft.latest.current.value
    if (!prompt?.trim() || sending || frozen) return
    const messageId = previous?.messageId || crypto.randomUUID()
    const answerId = messageId + ':answer'
    const ctrl = new AbortController()
    controller.current = ctrl
    const draftRevision = previous || keepDraft ? undefined : study.draft.change('').revision
    setSending(true)
    setError('')
    setMessages(items => previous
      ? items.map(item => item.id === answerId ? { ...item, text: '', findings: [], error: null } : item)
      : [...items, { id: messageId, role: 'user', text: prompt, persisted: false },
        { id: answerId, role: 'assistant', messageId, text: '', findings: [] }])
    let requestId = previous?.requestId
    try {
      if (keepDraft && !previous) await study.draft.persist()
      const response = await study.feedback({ kind: 'chat', text: prompt, messageId, retryOf: requestId, draftRevision }, ctrl.signal)
      await readStudyChat(response, frame => {
        if (frame.requestId) requestId = frame.requestId
        if (frame.accepted && draftRevision) study.draft.accepted({ revision: draftRevision })
        if (studyRef.current.frozen) return
        setMessages(items => items.map(item => {
          if (item.id === messageId && frame.accepted) return { ...item, persisted: true }
          if (item.id !== answerId) return item
          if (frame.reset) return { ...item, text: '', findings: [] }
          if (frame.finding) return { ...item, findings: [...item.findings, frame.finding] }
          if (frame.message) return { ...item, text: item.text + frame.message }
          return item
        }))
      })
    } catch (error) {
      if (!ctrl.signal.aborted) setMessages(items => items.map(item => item.id === answerId
        ? { ...item, requestId: error.requestId || requestId, error: error.message } : item))
    } finally {
      if (controller.current === ctrl) { controller.current = null; setSending(false) }
    }
  }
  async function send() {
    const prompt = draft
    if (!prompt.trim() || sending) return
    controller.current?.abort()
    const ctrl = new AbortController()
    controller.current = ctrl
    setError('')
    setSending(true)
    onBusy(true)
    setMessages(items => [...items, { role: 'user', text: prompt }, { role: 'assistant', text: '' }])
    try {
      const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' }, body: JSON.stringify({ prompt, taskNumber: task.number, mode }), signal: ctrl.signal })
      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        throw new Error(result.error || 'Request failed. Please try again.')
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      const structured = response.headers.get('content-type')?.includes('application/x-ndjson')
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        const chunk = decoder.decode(value, { stream: !done })
        let findings = []
        let text = chunk
        if (structured) {
          const lines = (buffer + chunk).split('\n')
          buffer = done ? '' : lines.pop()
          const frames = lines.filter(Boolean).map(line => JSON.parse(line))
          findings = frames.flatMap(frame => frame.finding ? [frame.finding] : [])
          text = frames.map(frame => frame.message || '').join('\n\n')
        }
        if (findings.length || text) {
          setMessages(items => {
            const last = items[items.length - 1]
            return [...items.slice(0, -1), {
              ...last, text: last.text + text, findings: [...(last.findings || []), ...findings],
            }]
          })
        }
        if (done) break
      }
    } catch (e) {
      if (e.name !== 'AbortError') {
        setError(e.message)
        setMessages(items => {
          const next = [...items]
          const last = next[next.length - 1]
          if (last?.role === 'assistant' && !last.text) next[next.length - 1] = { ...last, text: e.message }
          return next
        })
      }
    } finally {
      if (controller.current === ctrl) { controller.current = null; setSending(false); onBusy(false) }
    }
  }
  async function submit() {
    if (!draft.trim() || submitting || submitted) return
    setSubmitting(true)
    onBusy(true)
    setError('')
    try {
      await post('/api/submissions', { id: crypto.randomUUID(), prompt: draft, taskNumber: task.number, condition, mode, submittedAt: new Date().toISOString(), firstEditAt: null, participant: '', trial: null, ratings: null, events: [], audits: [] })
      setSubmittedPrompt(draft)
    } catch (e) { setError(e.message) }
    finally { setSubmitting(false); onBusy(false); setConfirming(false) }
  }
  if (!ready) return <section className="card editor-card" role="status">Restoring chat…</section>
  return <section className="card editor-card chat-card">
    <div className={`chat-log${study ? ' study-sensitive' : ''}`} ref={logRef} aria-live="polite">
      {messages.length === 0 && <p className="chat-empty">{keepDraft ? 'Ask for feedback on your draft. Replies appear here.' : 'Send your prompt. Feedback appears here as it is written.'}</p>}
      {messages.map((item, index) => <div key={item.id || index} className={`chat-bubble ${item.role}`}>
        {item.role === 'user' ? item.text : <>
          <FeedbackGroups findings={item.findings} quoteExcerpt />
          {item.text && <ChatText text={item.text} />}
          {item.error && <div className="study-chat-error"><p role="status">{item.error}</p>
            {!frozen && <button type="button" disabled={sending} onClick={() => {
              study.log('feedback_retry_clicked', { requestId: item.requestId })
              sendStudy(item)
            }}>Retry</button>}
          </div>}
          {!item.error && !item.text && !item.findings?.length && !frozen && <span className="spinner" aria-label="Writing feedback" />}
        </>}
      </div>)}
    </div>
    <div className="chat-compose">
      <textarea aria-label="Prompt message" value={composer} maxLength={20000} placeholder="Write your prompt…" disabled={frozen || (!keepDraft && sending) || submitting}
        onBlur={() => { if (study && !frozen) study.draft.persist().catch(() => {}) }}
        onChange={e => study ? study.draft.change(e.target.value) : setDraft(e.target.value)}
        onKeyDown={e => { if (!keepDraft && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (study) sendStudy(); else send() } }} />
      <button className="primary" type="button" disabled={!composer.trim() || sending || frozen} onClick={() => study ? sendStudy() : send()}>{keepDraft ? 'Ask for feedback' : 'Send'}</button>
    </div>
    {study ? <StudyFinish eligible={keepDraft ? composer : eligible?.text} frozen={frozen || (keepDraft && sending)}
      onSubmit={() => study.onSubmit(keepDraft ? undefined : eligible?.id)}
      log={study.log} chat={!keepDraft} unsent={!keepDraft && Boolean(composer.trim())} /> : <>
      <div className="actions"><button className="primary" type="button" disabled={!draft.trim() || submitting || submitted || sending} onClick={() => setConfirming(true)}>{submitting ? 'Submitting…' : submitted ? 'Submitted' : 'Submit prompt'}</button></div>
      <ConfirmSubmit open={confirming} busy={submitting} onCancel={() => { if (!submitting) setConfirming(false) }} onConfirm={submit} />
    </>}
    {error && <p className="banner error" role="alert">{error}</p>}
  </section>
}
