'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { clearLocal, getLocal, setLocal } from './transport.js'

export function useStudyDraft({ key, serverValue, serverRevision, enabled, save, onStorageError }) {
  const [current, setCurrent] = useState({ value: serverValue, revision: serverRevision })
  const [status, setStatus] = useState('saved')
  const [ready, setReady] = useState(false)
  const latest = useRef(current)
  const ack = useRef(serverRevision)
  const saveRef = useRef(save)
  const enabledRef = useRef(enabled)
  const timer = useRef()
  const outstanding = useRef(new Map())
  saveRef.current = save
  enabledRef.current = enabled

  useEffect(() => {
    const local = getLocal(key)
    if (local?.revision > latest.current.revision && typeof local.value === typeof latest.current.value) {
      latest.current = local
      setCurrent(local)
      setStatus('pending')
    }
    setReady(true)
    return () => window.clearTimeout(timer.current)
  }, [key])

  useEffect(() => {
    if (serverRevision <= ack.current) return
    ack.current = serverRevision
    if (serverRevision < latest.current.revision) return
    latest.current = { value: serverValue, revision: serverRevision }
    setCurrent(latest.current)
    clearLocal(key)
    setStatus('saved')
  }, [key, serverRevision, serverValue])

  const persist = useCallback(async (entry = latest.current) => {
    if (entry.revision <= ack.current) return entry
    if (!enabledRef.current) throw new Error('This task is no longer editable.')
    if (outstanding.current.has(entry.revision)) return outstanding.current.get(entry.revision)
    setStatus('saving')
    const pending = (async () => {
      try {
        const accepted = await saveRef.current(entry)
        if (accepted === false) throw new Error('This draft could not be saved.')
        ack.current = Math.max(ack.current, entry.revision)
        if (latest.current.revision <= ack.current) { clearLocal(key); setStatus('saved') }
        return entry
      } catch (error) {
        if (entry.revision > ack.current) setStatus(navigator.onLine ? 'error' : 'offline')
        throw error
      } finally { outstanding.current.delete(entry.revision) }
    })()
    outstanding.current.set(entry.revision, pending)
    return pending
  }, [key])

  const change = useCallback(value => {
    const entry = { value, revision: latest.current.revision + 1 }
    latest.current = entry
    setCurrent(entry)
    if (!setLocal(key, entry)) onStorageError?.()
    setStatus('pending')
    return entry
  }, [key, onStorageError])

  useEffect(() => {
    if (!ready || !enabled || current.revision <= ack.current) return
    timer.current = window.setTimeout(() => { persist(current).catch(() => {}) }, 500)
    return () => window.clearTimeout(timer.current)
  }, [current, enabled, persist, ready])

  useEffect(() => {
    const sync = () => { if (enabledRef.current) persist().catch(() => {}) }
    window.addEventListener('online', sync)
    window.addEventListener('focus', sync)
    window.addEventListener('pagehide', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('focus', sync)
      window.removeEventListener('pagehide', sync)
    }
  }, [persist])

  useEffect(() => {
    if (status !== 'error' || !enabled) return
    const retry = window.setInterval(() => {
      if (navigator.onLine && !outstanding.current.size) persist().catch(() => {})
    }, 5000)
    return () => window.clearInterval(retry)
  }, [enabled, persist, status])

  function accepted(entry) {
    ack.current = Math.max(ack.current, entry.revision)
    if (latest.current.revision <= ack.current) { clearLocal(key); setStatus('saved') }
  }
  return { ...current, status, ready, change, persist, accepted, latest }
}

