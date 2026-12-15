'use client'
import { useEffect, useRef } from 'react'

export function useStudyReplay(active, state, config, command) {
  const sessionId = state?.id
  const post = useRef(command)
  const tracker = useRef(null)
  const stage = useRef(null)
  useEffect(() => {
    if (!active || !config || !state?.stage) return
    stage.current = {
      stage: state.stageIndex,
      kind: state.stage.kind,
      condition: state.stage.condition,
      task: state.stage.taskNumber,
      position: state.stage.position,
      practice: state.stage.kind === 'demo',
      protocol_version: state.protocolVersion,
    }
    tracker.current?.(stage.current)
  }, [active, config, state?.stageIndex, state?.id])
  useEffect(() => { post.current = command }, [command])
  useEffect(() => {
    if (!active || !config) return
    let disposed = false
    let sdk
    let timer
    let reported
    const boot = async () => {
      const { default: posthog } = await import('posthog-js')
      if (disposed) return
      sdk = posthog
      if (!posthog.__loaded) posthog.init(config.key, {
        api_host: config.host,
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        capture_exceptions: false,
        disable_session_recording: true,
        enable_recording_console_log: false,
        persistence: 'memory',
        disable_surveys: true,
        session_recording: {
          maskAllInputs: true,
          maskTextSelector: '.study-sensitive, .study-sensitive *',
          blockSelector: '.study-replay-block',
          recordHeaders: false,
          recordBody: false,
        },
      })
      posthog.identify(sessionId)
      posthog.startSessionRecording()
      tracker.current = value => posthog.capture('study_stage', value)
      if (stage.current) tracker.current(stage.current)
      const report = async () => {
        const id = posthog.get_session_id()
        if (!id || disposed) return false
        const status = posthog.sessionRecordingStarted() ? 'active' : 'requested'
        const key = id + ':' + status
        if (reported !== key) {
          reported = key
          try { await post.current({ action: 'replay', id, status }) }
          catch { if (reported === key) reported = null }
        }
        return status === 'active'
      }
      await report()
      let ticks = 0
      if (disposed) return
      timer = window.setInterval(async () => {
        if (await report()) { ticks = 0; return }
        if (++ticks === 6) post.current({ action: 'incident', kind: 'replay_unavailable' }).catch(() => {})
      }, 5000)
    }
    boot().catch(() => { if (!disposed) post.current({ action: 'incident', kind: 'replay_unavailable' }).catch(() => {}) })
    return () => {
      disposed = true
      tracker.current = null
      window.clearInterval(timer)
      if (sdk) { sdk.stopSessionRecording(); sdk.reset() }
    }
  }, [active, sessionId, config])
}

