'use client'
import { useEffect, useRef } from 'react'

export default function ConfirmSubmit({ open, busy, onCancel, onConfirm }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])
  return <dialog ref={ref} className="confirm" onKeyDown={event => { if (event.key === 'Escape' && !busy) onCancel() }} onCancel={event => { event.preventDefault(); if (!busy) onCancel() }}>
    <h3>Submit this prompt?</h3>
    <p>This saves the prompt you have written as your final submission.</p>
    <div className="actions">
      <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      <button className="primary" type="button" onClick={onConfirm} disabled={busy}>{busy ? 'Submitting…' : 'Submit prompt'}</button>
    </div>
  </dialog>
}
