function renderFindings(findings) {
  return findings.filter(item => item.question).map(item => <div className="lint-finding" key={item.id}>
    {item.topic && <p className="topic">{item.topic}</p>}
    {item.explanation && <p>{item.explanation}</p>}
    <p>{item.question}</p>
  </div>)
}

export default function FeedbackGroups({ findings = [], quoteExcerpt = false }) {
  if (!quoteExcerpt) return renderFindings(findings)

  const byExcerpt = new Map()
  for (const finding of findings) {
    const excerpt = finding.excerpt || ''
    if (!byExcerpt.has(excerpt)) byExcerpt.set(excerpt, [])
    byExcerpt.get(excerpt).push(finding)
  }
  return [...byExcerpt].map(([excerpt, items]) => <div className="feedback-phrase" key={excerpt}>
    {excerpt && <h3 className="feedback-excerpt"><q>{excerpt}</q></h3>}
    {renderFindings(items)}
  </div>)
}
