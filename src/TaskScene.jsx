'use client'
import { useEffect, useRef } from 'react'

export default function TaskScene({ task, restrictCopy = false }) {
  const brief = useRef(null)

  useEffect(() => {
    if (!restrictCopy) return
    function preventBriefCopy(event) {
      if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) return
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) return
      for (let i = 0; i < selection.rangeCount; i++) {
        if (selection.getRangeAt(i).intersectsNode(brief.current)) {
          event.preventDefault()
          return
        }
      }
    }
    document.addEventListener('copy', preventBriefCopy)
    return () => document.removeEventListener('copy', preventBriefCopy)
  }, [restrictCopy])
  return <aside className="task-column">
    <section ref={brief} className={restrictCopy ? 'card task-brief study-task-brief' : 'card task-brief'}
      onDragStart={restrictCopy ? event => event.preventDefault() : undefined}>
      <h2>{task.name}</h2>
      {task.scenario.split('\n\n').map(paragraph => <p key={paragraph}>{paragraph}</p>)}
      <p>{task.goal}</p>
      <h3>Your task</h3>
      <p>{task.writingInstructions}</p>
    </section>
  </aside>
}
