const categories = { ambiguity: 'Ambiguity', incompleteness: 'Incompleteness', inconsistency: 'Inconsistency' }

function renderFindings(findings) {
  return findings.map(item => <div className="lint-finding" key={item.id}>
    {item.topic && <p className="topic">{item.topic}</p>}
    <p>{item.question}</p>
  </div>)
}

export default function FeedbackGroups({ findings = [], quoteExcerpt = false }) {
  return Object.entries(categories).map(([type, label]) => {
    const matching = findings.filter(finding => finding.type === type)
    if (!matching.length) return null
    const explained = matching.filter(item => item.question)
    const byExcerpt = new Map()
    if (quoteExcerpt) {
      for (const item of explained) {
        const excerpt = item.excerpt || ''
        if (!byExcerpt.has(excerpt)) byExcerpt.set(excerpt, [])
        byExcerpt.get(excerpt).push(item)
      }
    }
    return <div className="lint-category" key={type}>
      <h3 className="lint-category-heading">{label}</h3>
      {quoteExcerpt ? [...byExcerpt].map(([excerpt, items]) => <div className="feedback-phrase" key={excerpt}>
        {excerpt && <h4 className="feedback-excerpt"><q>{excerpt}</q></h4>}
        {renderFindings(items)}
      </div>) : renderFindings(explained)}
    </div>
  })
}
