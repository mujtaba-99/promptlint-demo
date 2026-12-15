'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { clearLocal, getLocal, setLocal } from './transport.js'

function sameDraft(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key])
}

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
    const local = latest.current
    const pending = local.revision > ack.current
    ack.current = serverRevision
    if (serverRevision < local.revision) return
    if (pending && !sameDraft(local.value, serverValue)) {
      // Another tab saved first. Keep the local edit and give it a new revision.
      const next = { value: local.value, revision: serverRevision + 1 }
      latest.current = next
      setCurrent(next)
      setLocal(key, next)
      setStatus('pending')
      return
    }
    latest.current = { value: serverValue, revision: serverRevision }
    setCurrent(latest.current)
    clearLocal(key)
    setStatus('saved')
  }, [key, serverRevision, serverValue])

  const persist = useCallback(async function persistDraft(entry = latest.current, canRetry = true) {
    if (entry.revision <= ack.current) {
      if (entry === latest.current || sameDraft(entry.value, latest.current.value)) return latest.current
      throw new Error('A more recent draft has already been saved.')
    }
    if (!enabledRef.current) throw new Error('This task is no longer editable.')
    if (outstanding.current.has(entry.revision)) return outstanding.current.get(entry.revision)
    setStatus('saving')
    const pending = (async () => {
      try {
        const saved = await saveRef.current(entry)
        if (saved === false) throw new Error('This draft could not be saved.')
        if (!sameDraft(saved.value, entry.value)) {
          const local = latest.current
          ack.current = Math.max(ack.current, saved.revision)
          if (!sameDraft(local.value, entry.value)) throw new Error('A more recent draft has already been saved.')
          const next = { value: local.value, revision: Math.max(ack.current + 1, local.revision) }
          latest.current = next
          setCurrent(next)
          setLocal(key, next)
          setStatus('pending')
          if (canRetry) return persistDraft(next, false)
          throw new Error('This draft could not be saved. Please try again.')
        }
        ack.current = Math.max(ack.current, saved.revision)
        if (latest.current === entry && saved.revision !== entry.revision) {
          latest.current = saved
          setCurrent(saved)
        }
        if (latest.current.revision <= ack.current) { clearLocal(key); setStatus('saved') }
        return saved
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

