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
// Keep underlines on phrases the user has not edited. An insertion or deletion shifts later phrases and drops only the phrase that was changed.
export function rebaseFindings(oldPrompt, newPrompt, findings) {
  if (!Array.isArray(findings) || oldPrompt === newPrompt) return findings || []
  let prefix = 0
  const min = Math.min(oldPrompt.length, newPrompt.length)
  while (prefix < min && oldPrompt[prefix] === newPrompt[prefix]) prefix++
  let oldEnd = oldPrompt.length
  let newEnd = newPrompt.length
  while (oldEnd > prefix && newEnd > prefix && oldPrompt[oldEnd - 1] === newPrompt[newEnd - 1]) { oldEnd--; newEnd-- }
  const delta = newEnd - oldEnd
  return findings.flatMap(f => {
    if (!Number.isInteger(f.start) || !Number.isInteger(f.end) || f.end <= f.start) return f.excerpt ? [] : [f]
    let start = f.start
    let end = f.end
    if (end <= prefix) { /* before the edit */ }
    else if (start >= oldEnd) { start += delta; end += delta }
    else return []
    if (start < 0 || end > newPrompt.length || newPrompt.slice(start, end) !== oldPrompt.slice(f.start, f.end)) return []
    return [{ ...f, start, end, excerpt: newPrompt.slice(start, end) }]
  })
}
export function mergeFindings(kept, fresh) {
  const used = new Set()
  const overlaps = (a, b) => Number.isInteger(a.start) && Number.isInteger(b.start) && a.start < b.end && b.start < a.end
  const merged = (kept || []).map(old => {
    const index = (fresh || []).findIndex((item, i) => !used.has(i) && overlaps(old, item))
    if (index < 0) return old
    used.add(index)
    return fresh[index]
  })
  ;(fresh || []).forEach((item, i) => { if (!used.has(i)) merged.push(item) })
  return merged
}
// Give each connected overlap one range and one stable set of findings.
export function segmentsFor(prompt, findings) {
  const anchored = findings
    .filter(f => Number.isInteger(f.start) && Number.isInteger(f.end) && f.start >= 0 && f.end <= prompt.length && f.end > f.start)
    .sort((a, b) => a.start - b.start)
  const groups = []
  for (const finding of anchored) {
    const last = groups.at(-1)
    if (last && finding.start < last.end) {
      last.end = Math.max(last.end, finding.end)
      last.findings.push(finding)
    } else {
      groups.push({ start: finding.start, end: finding.end, findings: [finding] })
    }
  }
  const parts = []
  let cursor = 0
  for (const group of groups) {
    if (cursor < group.start) parts.push({ start: cursor, text: prompt.slice(cursor, group.start), findings: [] })
    parts.push({ start: group.start, text: prompt.slice(group.start, group.end), findings: group.findings })
    cursor = group.end
  }
  if (cursor < prompt.length) parts.push({ start: cursor, text: prompt.slice(cursor), findings: [] })
  return parts
}
