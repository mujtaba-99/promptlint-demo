'use client'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../components/ui/study-controls.jsx'

export default function StudyFinish({ eligible, frozen, onSubmit, log, chat = false, unsent = false }) {
  const dialog = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (frozen && dialog.current?.open) dialog.current.close()
  }, [frozen])
  function cancel() {
    if (busy) return
    dialog.current.close()
    log('submission_confirmation_cancelled')
  }
  async function confirm() {
    if (busy || frozen) return
    log('submission_confirmation_accepted')
    setBusy(true)
    setError('')
    try {
      await onSubmit()
      dialog.current?.close()
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  return <div className="actions">
    <Button type="button" variant="outline" disabled={frozen || !eligible?.trim()} onClick={() => {
      setError('')
      log('completion_control_clicked')
      dialog.current.showModal()
    }}>I'm satisfied with my prompt</Button>
    <dialog ref={dialog} className="confirm study-confirm" aria-labelledby="study-finish-title"
      onCancel={event => { event.preventDefault(); cancel() }}>
      <h3 id="study-finish-title">Finish this task?</h3>
      <p>Are you sure you want to submit your final prompt? You won't be able to edit it after submitting.</p>
      {chat && <p>Your last sent message will be submitted.</p>}
      {unsent && <p>The draft in the message box will not be submitted.</p>}
      <pre className="study-sensitive" tabIndex={0} aria-label="Final prompt preview">{eligible}</pre>
      {error && <p className="banner error" role="alert">{error}</p>}
      <div className="actions">
        <Button type="button" variant="outline" autoFocus disabled={busy} onClick={cancel}>Keep editing</Button>
        <Button type="button" disabled={busy || frozen} onClick={confirm}>{busy ? 'Saving prompt…' : 'Submit final prompt'}</Button>
      </div>
    </dialog>
  </div>
}

