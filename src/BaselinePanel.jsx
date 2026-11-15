import { useEffect, useMemo, useRef, useState } from 'react'
import { SAMPLE_PROMPT, SEVERITY, auditPrompt } from './audit.js'

const RANK = { red: 0, orange: 1, yellow: 2 }

const BORDER = {
  red: 'border-red-500',
  orange: 'border-orange-400',
  yellow: 'border-yellow-400',
}

export default function BaselinePanel() {
  const [prompt, setPrompt] = useState(SAMPLE_PROMPT)
  const [status, setStatus] = useState('editing')
  const [findings, setFindings] = useState([])
  const [notice, setNotice] = useState('')
  const timer = useRef(0)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const ordered = useMemo(() => {
    return [...findings].sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.start - b.start)
  }, [findings])

  const serious = findings.filter((finding) => finding.severity === 'red').length

  function runAudit() {
    if (!prompt.trim()) {
      setNotice('Write a prompt first, then audit it.')
      return
    }
    setNotice('')
    setFindings([])
    setStatus('auditing')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      setFindings(auditPrompt(prompt))
      setStatus('audited')
    }, 1600)
  }

  function submit() {
    if (status !== 'audited') {
      setNotice('Prompt submitted without an audit. The model will guess any decision this prompt leaves out.')
      return
    }
    if (serious > 0) {
      setNotice(
        `Prompt submitted with ${serious} serious ${serious === 1 ? 'issue' : 'issues'} still open. The model will guess those decisions.`,
      )
      return
    }
    setNotice('Prompt submitted. Code generation would start from this version.')
  }

  return (
    <section className="flex min-h-0 flex-col overflow-auto rounded-2xl bg-white shadow-sm">
      <div className="border-b border-stone-200 px-5 py-4">
        <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
          Implementation prompt
        </p>
        <h2 className="mt-1 text-lg font-semibold text-stone-900">Tell the model how to build it</h2>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <textarea
          value={prompt}
          onChange={(event) => {
            setPrompt(event.target.value)
            setNotice('')
            setStatus('editing')
            setFindings([])
          }}
          disabled={status === 'auditing'}
          aria-label="Implementation prompt"
          className="min-h-36 resize-none rounded-xl border border-stone-300 bg-stone-50 p-4 text-[15px] leading-7 text-stone-900 outline-none focus:border-stone-500 focus:ring-2 focus:ring-stone-200 disabled:opacity-70"
        />

        {status === 'auditing' && (
          <p className="flex items-center gap-2 text-sm text-stone-700" role="status">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-stone-300 border-t-stone-800" />
            The AI is understanding your prompt…
          </p>
        )}

        {status === 'audited' && ordered.length === 0 && (
          <p className="text-sm text-stone-600" role="status">
            No open decisions found in this prompt.
          </p>
        )}

        {status === 'audited' && ordered.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Ambiguities">
            {ordered.map((finding) => (
              <li
                key={finding.id}
                className={`rounded-lg border border-stone-200 border-l-4 bg-white px-3 py-2 ${BORDER[finding.severity]}`}
              >
                <p className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${SEVERITY[finding.severity].chip}`}>
                    <span className={`h-2 w-2 rounded-full ${SEVERITY[finding.severity].dot}`} />
                    {SEVERITY[finding.severity].label}
                  </span>
                  <span className="text-sm font-medium text-stone-900">“{finding.excerpt}”</span>
                </p>
                <p className="mt-1.5 text-xs font-semibold tracking-wide text-stone-500 uppercase">
                  The model is assuming
                </p>
                <p className="text-sm leading-snug text-stone-800">{finding.assumption}</p>
                <p className="mt-1.5 text-xs font-semibold tracking-wide text-stone-500 uppercase">
                  Question
                </p>
                <p className="text-sm leading-snug text-stone-800">{finding.question}</p>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={runAudit}
            disabled={status === 'auditing'}
            className="rounded-lg bg-stone-300 px-4 py-2 text-sm font-medium text-black hover:bg-stone-700 disabled:opacity-60"
          >
            Audit
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={status === 'auditing'}
            className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-60"
          >
            Submit
          </button>
        </div>

        {notice && (
          <p className="rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-800" role="status">
            {notice}
          </p>
        )}
      </div>
    </section>
  )
}
