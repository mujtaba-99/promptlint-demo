const categories = { ambiguity: 'Ambiguity', incompleteness: 'Incompleteness', inconsistency: 'Inconsistency' }

function renderFindings(findings) {
  return findings.map(item => <div className="lint-finding" key={item.id}>
    {item.topic && <p className="topic">{item.topic}</p>}
    {item.explanation && <p>{item.explanation}</p>}
    <p>{item.question}</p>
  </div>)
}

function renderCategories(findings, Heading) {
  return Object.entries(categories).map(([type, label]) => {
    const matching = findings.filter(finding => finding.type === type)
    if (!matching.length) return null
    return <div className="lint-category" key={type}>
      <Heading className="lint-category-heading">{label}</Heading>
      {renderFindings(matching.filter(item => item.question))}
    </div>
  })
}

export default function FeedbackGroups({ findings = [], quoteExcerpt = false }) {
  if (!quoteExcerpt) return renderCategories(findings, 'h3')

  const byExcerpt = new Map()
  for (const finding of findings) {
    const excerpt = finding.excerpt || ''
    if (!byExcerpt.has(excerpt)) byExcerpt.set(excerpt, [])
    byExcerpt.get(excerpt).push(finding)
  }
  return [...byExcerpt].map(([excerpt, items]) => <div className="feedback-phrase" key={excerpt}>
    {excerpt && <h3 className="feedback-excerpt"><q>{excerpt}</q></h3>}
    {renderCategories(items, excerpt ? 'h4' : 'h3')}
  </div>)
}
