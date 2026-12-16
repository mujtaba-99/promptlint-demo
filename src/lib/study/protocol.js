import protocol from '../../../study-protocol.json' with { type: 'json' }

export { protocol }

export const studyLinkCount = 2 * protocol.orders.length
export const studyConditionLabels = { A: 'Inline Feedback', B: 'Chat Feedback' }
export const comparisonChoices = [
  { value: 'inline', label: studyConditionLabels.A },
  { value: 'no_clear_preference', label: 'No clear preference' },
  { value: 'chat', label: studyConditionLabels.B },
]

export function studyOrder(value) {
  return /^[1-8]$/.test(String(value)) ? protocol.orders[Number(value) - 1] : undefined
}

export function studyEntry(value) {
  const segment = String(value)
  if (!/^[1-9]\d?$/.test(segment)) return undefined
  const link = Number(segment)
  if (link > studyLinkCount) return undefined
  return { link, order: protocol.orders[(link - 1) % protocol.orders.length].order }
}

export function assignmentFor(order) {
  const assignment = studyOrder(order)
  if (!assignment) return null
  const stages = []
  for (let block = 0; block < 2; block++) {
    const condition = assignment.conditions[block * 2]
    stages.push({ kind: 'demo', block: block + 1, condition, taskNumber: protocol.demo.number, seconds: protocol.demoDurationSeconds })
    for (let offset = 0; offset < 2; offset++) {
      const position = block * 2 + offset
      stages.push({ kind: 'task', position: position + 1, block: block + 1, condition, taskNumber: protocol.tasks[assignment.tasks[position]], seconds: protocol.taskDurationSeconds })
    }
    stages.push({ kind: 'survey', block: block + 1, condition, survey: 'condition' })
  }
  stages.push({ kind: 'survey', survey: 'final' })
  return { order: assignment.order, stages, questionnaireVersion: protocol.questionnaireVersion, surveys: protocol.surveys, chatDraftSubmission: true }
}

export function validatedAnswers(items, answers, complete = false) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return null
  const result = {}
  for (const item of items) {
    const value = answers[item.id]
    if (value === undefined) {
      if (complete && !item.optional) return null
      continue
    }
    const valid = item.type === 'text' ? typeof value === 'string' && value.length <= 4000
      : item.type === 'comparison_choice' ? comparisonChoices.some(choice => choice.value === value)
      : value === 'na' ? item.na
      : Number.isInteger(value) && (item.type === 'tlx' ? value >= 0 && value <= 100 && value % 5 === 0 : value >= 1 && value <= 7)
    if (!valid) return null
    result[item.id] = value
  }
  return result
}

