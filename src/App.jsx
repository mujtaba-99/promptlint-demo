import BaselinePanel from './BaselinePanel.jsx'
import PromptPanel from './PromptPanel.jsx'
import TaskVideo from './TaskVideo.jsx'

export default function App() {
  const baseline = window.location.pathname.replace(/\/$/, '') === '/baseline'

  return (
    <div className="flex min-h-full flex-col lg:h-full lg:overflow-hidden">
      <header className="flex items-baseline justify-between gap-4 px-5 py-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-stone-900">
            {baseline ? 'Baseline' : 'PromptLint'}
          </h1>
        </div>
        <a
          href={baseline ? '/' : '/baseline'}
          className="text-sm font-medium text-stone-600 underline decoration-stone-300 underline-offset-4 hover:text-stone-900"
        >
          {baseline ? 'Open PromptLint' : 'Open baseline'}
        </a>
      </header>
      <main className="grid flex-1 grid-cols-1 gap-4 px-4 pb-4 md:grid-cols-2 md:min-h-0">
        <TaskVideo />
        {baseline ? <BaselinePanel /> : <PromptPanel />}
      </main>
    </div>
  )
}
