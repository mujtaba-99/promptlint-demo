import data from '../tasks.json'

export const SEVERITY = {
  red: {
    label: 'Serious',
    mark: 'bg-red-200 text-red-950 ring-red-400',
    dot: 'bg-red-600',
    chip: 'bg-red-100 text-red-900',
  },
  orange: {
    label: 'Normal',
    mark: 'bg-orange-200 text-orange-950 ring-orange-400',
    dot: 'bg-orange-500',
    chip: 'bg-orange-100 text-orange-950',
  },
  yellow: {
    label: 'Warning',
    mark: 'bg-yellow-200 text-yellow-950 ring-yellow-400',
    dot: 'bg-yellow-400',
    chip: 'bg-yellow-100 text-yellow-950',
  },
}

export function getTask(number = data.tasks[0].number) {
  return data.tasks.find((task) => task.number === number)
}

export const SAMPLE_PROMPT = getTask().starterPrompt

function isResolved(text, ambiguity) {
  return ambiguity.resolvedWhen.every((pattern) => new RegExp(pattern, 'i').test(text))
}

function occurrences(lower, triggers) {
  const found = []
  for (const trigger of triggers) {
    const needle = trigger.toLowerCase()
    let start = lower.indexOf(needle)
    while (start !== -1) {
      found.push({ start, end: start + needle.length })
      start = lower.indexOf(needle, start + 1)
    }
  }
  return found
}

export function auditPrompt(text, taskNumber) {
  const lower = text.toLowerCase()
  const candidates = []

  for (const ambiguity of getTask(taskNumber).ambiguities) {
    if (isResolved(text, ambiguity)) continue
    const spots = occurrences(lower, ambiguity.triggers)
    if (spots.length) candidates.push({ ambiguity, spots })
  }

  candidates.sort((a, b) => a.spots[0].start - b.spots[0].start)

  const kept = []
  for (const { ambiguity, spots } of candidates) {
    const spot = spots.find((s) => kept.every((k) => s.end <= k.start || s.start >= k.end))
    if (!spot) continue
    kept.push({
      id: ambiguity.id,
      severity: ambiguity.severity,
      assumption: ambiguity.modelAssumption,
      question: ambiguity.question,
      start: spot.start,
      end: spot.end,
      excerpt: text.slice(spot.start, spot.end),
    })
  }

  return kept.sort((a, b) => a.start - b.start)
}
