import { useEffect, useMemo, useRef, useState } from 'react'
import { SAMPLE_PROMPT, SEVERITY, auditPrompt } from './audit.js'

function segmentsFor(text, findings) {
  const parts = []
  let cursor = 0
  findings.forEach((finding, index) => {
    if (finding.start > cursor) {
      parts.push({ type: 'text', text: text.slice(cursor, finding.start), key: `t-${cursor}` })
    }
    parts.push({ type: 'mark', text: text.slice(finding.start, finding.end), finding, key: finding.id || index })
    cursor = finding.end
  })
  if (cursor < text.length) {
    parts.push({ type: 'text', text: text.slice(cursor), key: `t-${cursor}` })
  }
  return parts
}

export default function PromptPanel() {
  const [prompt, setPrompt] = useState(SAMPLE_PROMPT)
  const [status, setStatus] = useState('editing')
  const [findings, setFindings] = useState([])
  const [tip, setTip] = useState(null)
  const [notice, setNotice] = useState('')
  const timer = useRef(0)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const counts = useMemo(() => {
    return findings.reduce(
      (total, finding) => {
        total[finding.severity] += 1
        return total
      },
      { red: 0, orange: 0, yellow: 0 },
    )
  }, [findings])

  function runAudit() {
    const trimmed = prompt.trim()
    if (!trimmed) {
      setNotice('Write a prompt first, then audit it.')
      return
    }
    setNotice('')
    setTip(null)
    setFindings([])
    setStatus('auditing')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      setFindings(auditPrompt(prompt))
      setStatus('audited')
    }, 1600)
  }

  function submit() {
    setTip(null)
    const serious = status === 'audited' ? counts.red : null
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

  function placeTip(finding, element) {
    const rect = element.getBoundingClientRect()
    const width = 320
    let left = rect.left
    if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12
    if (left < 12) left = 12
    const below = rect.bottom + 8
    const showAbove = below + 200 > window.innerHeight
    setTip({
      finding,
      left,
      top: showAbove ? rect.top - 8 : below,
      above: showAbove,
    })
  }

  const parts = segmentsFor(prompt, findings)

  return (
    <section className="flex min-h-0 flex-col overflow-auto rounded-2xl bg-white shadow-sm">
      <div className="border-b border-stone-200 px-5 py-4">
        <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
          Implementation prompt
        </p>
        <h2 className="mt-1 text-lg font-semibold text-stone-900">Tell the model how to build it</h2>
        <p className="mt-1 text-sm leading-relaxed text-stone-600">
        </p>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex flex-wrap gap-2 text-xs">
          {Object.entries(SEVERITY).map(([key, value]) => (
            <span key={key} className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 ${value.chip}`}>
              <span className={`h-2 w-2 rounded-full ${value.dot}`} />
              {value.label}
              {status === 'audited' ? ` · ${counts[key]}` : ''}
            </span>
          ))}
        </div>

        {status === 'auditing' && (
          <p className="flex items-center gap-2 text-sm text-stone-700" role="status">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-stone-300 border-t-stone-800" />
            The AI is understanding your prompt…
          </p>
        )}

        {status === 'audited' && (
          <p className="text-sm text-stone-600">
            {findings.length === 0
              ? 'No open decisions found in this prompt.'
              : 'Hover a highlight to see what the model is assuming, and the question it would ask.'}
          </p>
        )}

        {status === 'audited' ? (
          <div className="min-h-48 flex-1 whitespace-pre-wrap rounded-xl border border-stone-300 bg-stone-50 p-4 text-[15px] leading-7 text-stone-900">
            {parts.map((part) =>
              part.type === 'text' ? (
                <span key={part.key}>{part.text}</span>
              ) : (
                <mark
                  key={part.key}
                  tabIndex={0}
                  onMouseEnter={(event) => placeTip(part.finding, event.currentTarget)}
                  onMouseLeave={() => setTip(null)}
                  onFocus={(event) => placeTip(part.finding, event.currentTarget)}
                  onBlur={() => setTip(null)}
                  className={`cursor-help rounded px-0.5 ring-1 ${SEVERITY[part.finding.severity].mark}`}
                >
                  {part.text}
                </mark>
              ),
            )}
          </div>
        ) : (
          <textarea
            value={prompt}
            onChange={(event) => {
              setPrompt(event.target.value)
              setNotice('')
            }}
            disabled={status === 'auditing'}
            aria-label="Implementation prompt"
            className="min-h-48 flex-1 resize-none rounded-xl border border-stone-300 bg-stone-50 p-4 text-[15px] leading-7 text-stone-900 outline-none focus:border-stone-500 focus:ring-2 focus:ring-stone-200 disabled:opacity-70"
          />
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

      {tip && (
        <div
          role="tooltip"
          className="fixed z-20 w-80 rounded-xl border border-stone-200 bg-white p-3 text-sm shadow-lg"
          style={{
            left: tip.left,
            top: tip.top,
            transform: tip.above ? 'translateY(-100%)' : undefined,
          }}
        >
          <p className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${SEVERITY[tip.finding.severity].chip}`}>
            {SEVERITY[tip.finding.severity].label}
          </p>
          <p className="mt-2 text-xs font-semibold tracking-wide text-stone-500 uppercase">
            The model is assuming
          </p>
          <p className="mt-1 leading-snug text-stone-800">{tip.finding.assumption}</p>
          <p className="mt-3 text-xs font-semibold tracking-wide text-stone-500 uppercase">
            Question
          </p>
          <p className="mt-1 leading-snug text-stone-800">{tip.finding.question}</p>
        </div>
      )}
    </section>
  )
}
