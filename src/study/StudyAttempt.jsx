'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import Workspace from '../Workspace.jsx'
import BaselineChat from '../BaselineChat.jsx'
import TaskScene from '../TaskScene.jsx'
import { Button, Card } from '../components/ui/study-controls.jsx'
import { clearLocal, getLocal, setLocal, studyEventBatchSize, studyFetch } from './transport.js'
import { saveText } from './StudySurvey.jsx'
import { useStudyDraft } from './useStudyDraft.js'

export default function StudyAttempt({ state, command, update, path, tab, refresh, starting, startError, retryStart }) {
  const { stage, task, attempt, stageIndex } = state
  const attemptId = attempt?.id
  const practice = stage.kind === 'demo'
  const inline = stage.condition === 'A'
  const conditionName = inline ? 'Inline' : 'Prompt Chat'
  const prefix = 'promptlint:study:' + state.id + ':' + stageIndex
  const remaining = useRemaining(attempt?.deadlineAt, state.serverTime)
  const active = Boolean(attempt && !attempt.finished && remaining > 0)
  const frozen = !active || state.readOnly
  const commandRef = useRef(command)
  commandRef.current = command
  const incident = useCallback(kind => {
    const pending = getLocal(prefix + ':incident') || {}
    pending[kind] = { attemptId, kind }
    setLocal(prefix + ':incident', pending)
    sendIncidents(commandRef.current, prefix).catch(() => {})
  }, [prefix, attemptId])

  useEffect(() => {
    if (remaining === 0 && attemptId && !attempt?.finished) refresh()
  }, [attemptId, attempt?.finished, remaining, refresh])
  useEffect(() => {
    if (!attemptId) return
    setLocal(prefix + ':attempt', { id: attemptId, condition: stage.condition })
    const offline = () => incident('offline')
    window.addEventListener('offline', offline)
    return () => window.removeEventListener('offline', offline)
  }, [attemptId, incident, prefix, stage.condition])
  useEffect(() => {
    if (!attempt || !frozen || (!attempt.finished && remaining !== 0)) return
    const cached = getLocal(prefix + ':draft')
    if (inline && cached?.revision > attempt.revision) incident('offline_draft_recovery')
  }, [attempt?.id, attempt?.revision, attempt?.finished, frozen, remaining, prefix, inline, incident])

  const log = useEvents(command, prefix, attempt?.id, !state.readOnly)
  const draft = useStudyDraft({
    key: prefix + ':draft',
    serverValue: inline ? attempt?.prompt || '' : attempt?.draft || '',
    serverRevision: inline ? attempt?.revision || 0 : attempt?.draftRevision || 0,
    enabled: !frozen,
    onStorageError: () => incident('storage_unavailable'),
    save: async ({ value, revision }) => {
      const saved = await command({ action: 'save', stage: stageIndex, attemptId: attempt.id, text: value, revision })
      update(saved)
      return saved.stageIndex === stageIndex && !saved.attempt?.finished &&
        (inline ? saved.attempt?.revision : saved.attempt?.draftRevision) === revision &&
        (inline ? saved.attempt?.prompt : saved.attempt?.draft) === value
    },
  })

  const finish = useMutation({ mutationFn: async ({ action, messageId }) => {
    const revision = inline && active && action === 'submit' ? (await draft.persist()).revision : undefined
    const result = await command({ action, stage: stageIndex, attemptId: attempt.id, revision, messageId })
    if (result.stageIndex > stageIndex || result.attempt?.finished) {
      if (!inline || draft.latest.current.revision <= (result.attempt?.revision ?? revision ?? attempt.revision)) clearLocal(prefix + ':draft')
    }
    return result
  }, onSuccess: update })

  const feedback = useCallback((payload, signal) => {
    return studyFetch(path + '/feedback', tab, { stage: stageIndex, attemptId, ...payload }, signal)
  }, [path, tab, stageIndex, attemptId])

  const study = { frozen, draft, feedback, log, attempt, onSubmit: messageId => finish.mutateAsync({ action: 'submit', messageId }) }
  const next = useCallback(async () => {
    if (active) await draft.persist().catch(() => {})
    return finish.mutateAsync({ action: 'next' }).catch(() => {})
  }, [active, draft.persist, finish.mutateAsync])
  return <>
    <Card className="study-stage">
      <div>
        <h1>{practice ? 'Practice for ' + conditionName : conditionName}</h1>
        {practice && <p>{inline ? 'Type your prompt, then hover over highlighted phrases to read feedback. Revise your prompt and practice submitting it when you are ready.'
          : 'Send your prompt to see feedback. Send your complete revised prompt each time. Your last sent message is the one you submit.'}
          {' '}Each study task has a ten-minute limit. You can finish sooner when you are satisfied.</p>}
        {!practice && !inline && <p>Send a complete prompt each time. Your last sent message will be submitted.</p>}
      </div>
      {remaining !== null && <div className="study-stage-timing">
        {attempt?.finished ? <p role="status">Practice complete</p> :
          <span role="timer" aria-label="Time remaining">{formatTime(remaining)}</span>}
        {!attempt?.finished && remaining === 0 && <p role="status">Time is up. Saving your work…</p>}
        {remaining > 0 && !attempt?.finished && <p className="study-save-status" role="status">{saveText(draft.status)}</p>}
      </div>}
      {practice && attempt && <Button type="button" disabled={state.readOnly || finish.isPending}
        onClick={next}>{finish.isPending ? 'Saving…' : 'Next'}</Button>}
    </Card>
    {finish.error && <p className="banner error" role="alert">{finish.error.message}</p>}
    <div className="workspace-grid study-workspace">
      <TaskScene task={task} />
      {!attempt ? <Card>
        {startError ? <><p role="alert">{startError.message}</p><Button type="button" variant="outline" onClick={retryStart}>Retry</Button></>
          : <p role="status">{starting ? 'Opening your task…' : 'Preparing your task…'}</p>}
      </Card> : inline
        ? <Workspace key={attempt.id} task={task} mode="live" condition="promptlint" study={study} />
        : <BaselineChat key={attempt.id} task={task} mode="live" condition="baseline" study={study} />}
    </div>
  </>
}

function useRemaining(deadline, serverTime) {
  const [remaining, setRemaining] = useState(null)
  const calibration = useRef(null)
  useEffect(() => {
    if (!deadline || !serverTime) return
    const estimate = performance.now() + Math.max(0, Date.parse(deadline) - Date.parse(serverTime))
    if (calibration.current?.deadline !== deadline) calibration.current = { deadline, at: estimate }
    else calibration.current.at = Math.min(calibration.current.at, estimate)
    const tick = () => setRemaining(Math.max(0, Math.ceil((calibration.current.at - performance.now()) / 1000)))
    tick()
    const timer = window.setInterval(tick, 200)
    return () => window.clearInterval(timer)
  }, [deadline, serverTime])
  return remaining
}

function formatTime(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

async function sendIncidents(command, prefix) {
  const key = prefix + ':incident'
  const pending = getLocal(key) || {}
  for (const [kind, incident] of Object.entries(pending)) {
    await command({ ...incident, action: 'incident' })
    const current = getLocal(key) || {}
    delete current[kind]
    if (Object.keys(current).length) setLocal(key, current)
    else clearLocal(key)
  }
}

function useEvents(command, prefix, attemptId, enabled) {
  const key = prefix + ':events'
  const active = useRef(false)
  const commandRef = useRef(command)
  commandRef.current = command
  const flush = useCallback(async () => {
    if (active.current || !enabled || !attemptId) return
    const batch = (getLocal(key) || []).slice(0, studyEventBatchSize)
    if (!batch.length) return
    active.current = true
    try {
      await commandRef.current({ action: 'event', attemptId, events: batch })
      const sent = new Set(batch.map(event => event.id))
      const pending = (getLocal(key) || []).filter(event => !sent.has(event.id))
      if (pending.length) setLocal(key, pending)
      else clearLocal(key)
    } catch { /* Retain events for the next reconnect. */ }
    finally { active.current = false }
  }, [attemptId, enabled, key])
  useEffect(() => {
    if (!enabled) return
    const tick = () => {
      flush()
      sendIncidents(commandRef.current, prefix).catch(() => {})
    }
    tick()
    const timer = window.setInterval(tick, 3000)
    window.addEventListener('online', tick)
    return () => { window.clearInterval(timer); window.removeEventListener('online', tick); tick() }
  }, [enabled, flush, prefix])
  return useCallback((type, metadata, renderedPrompt) => {
    if (!attemptId || !enabled) return
    const event = { id: crypto.randomUUID(), type, at: new Date().toISOString(), metadata, renderedPrompt }
    const events = [...(getLocal(key) || []), event]
    if (setLocal(key, events)) flush()
    else commandRef.current({ action: 'event', attemptId, events: [event] }).catch(() => {})
  }, [attemptId, enabled, flush, key])
}

