export const severity = { red: 'Serious', orange: 'Normal', yellow: 'Warning' }
export async function post(path, value, signal) {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value), signal })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Request failed. Please try again.')
  return result
}
export function download(name, value, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([typeof value === 'string' ? value : JSON.stringify(value, null, 2)], { type }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
// Preserve text even when model findings overlap.
export function segmentsFor(prompt, findings) {
  const anchored = findings.filter(f => Number.isInteger(f.start) && Number.isInteger(f.end) && f.start >= 0 && f.end <= prompt.length && f.end > f.start)
  const cuts = [...new Set([0, prompt.length, ...anchored.flatMap(f => [f.start, f.end])])].sort((a, b) => a - b)
  return cuts.slice(0, -1).map((start, i) => ({ start, text: prompt.slice(start, cuts[i + 1]), findings: anchored.filter(f => f.start <= start && f.end >= cuts[i + 1]) }))
}
