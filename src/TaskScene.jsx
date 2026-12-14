export default function TaskScene({ task }) {
  return <aside className="task-column">
    <section className="card task-brief">
      <h2>{task.name}</h2>
      {task.scenario.split('\n\n').map(paragraph => <p key={paragraph}>{paragraph}</p>)}
      <p>{task.goal}</p>
      <h3>Your task</h3>
      <p>{task.writingInstructions}</p>
    </section>
  </aside>
}
