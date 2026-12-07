'use client'
import { useEffect, useState } from 'react'
import TaskVideo from './TaskVideo.jsx'

export default function TaskScene({ task }) {
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(true)
  const steps = task.recording.shows || []
  useEffect(() => {
    if (!playing || steps.length < 2) return
    const timer = setInterval(() => setStep(s => (s + 1) % steps.length), 2400)
    return () => clearInterval(timer)
  }, [playing, steps.length])
  if (task.group === 'written') return <aside className="task-column">
    <section className="card task-brief">
      <h2>{task.name}</h2>
      {task.scenario.split('\n\n').map(paragraph => <p key={paragraph}>{paragraph}</p>)}
      <p>{task.goal}</p>
      <h3>Your task</h3>
      <p>{task.writingInstructions}</p>
    </section>
  </aside>
  return <aside className="task-column">
    <section className="card task-brief"><h2>{task.name}</h2><p>{task.feature}</p></section>
    <section className="card demo-card"><div className="section-heading"><h3>Feature walkthrough</h3><span className="badge">{task.recording.exists && task.recording.mediaUrl ? 'Recording' : 'Illustrated demo'}</span></div>
      {task.recording.exists && task.recording.mediaUrl ? <video controls src={task.recording.mediaUrl} aria-label={`${task.name} recording`} /> : task.number >= 1 ? <TaskVideo taskNumber={task.number} embedded /> : <><div className="pebble-window"><div className="pebble-nav"><strong>● pebble</strong><span>Alex</span></div><div className="pebble-content"><span className="avatar">A</span><h3>Your profile</h3><div className="scene-text">{steps[step]}</div><div className="scene-progress">{steps.map((_, i) => <button key={i} aria-label={`Show step ${i + 1}`} aria-current={step === i ? 'step' : undefined} className={step === i ? 'active' : ''} onClick={() => { setStep(i); setPlaying(false) }} />)}</div></div></div><div className="playback"><button onClick={() => setPlaying(p => !p)}>{playing ? 'Pause' : 'Play'}</button><button onClick={() => { setStep(0); setPlaying(true) }}>Replay</button><span>Step {step + 1} / {steps.length}</span></div></>}
      {task.number < 1 && !task.recording.exists && <p className="caption">An illustration of the visible steps. A real screen recording has not been provided.</p>}
    </section>
    <section className="card guide"><h3>Your task</h3><p>Describe how to build the feature. Underlines show up 0.2 seconds after you stop typing. Hover an underline to read the issue.</p><ol><li>Watch the walkthrough.</li><li>Write your implementation prompt, then pause.</li><li>Hover an underline, then revise.</li></ol><p className="caption">The walkthrough does not specify every behavior. You decide how the missing details should work.</p></section>
  </aside>
}
