// Render events can contain up to 20,000 characters. Keep retries under the API body limit.
export const studyEventBatchSize = 8

export async function studyFetch(url, tab, body, signal) {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-study-tab': tab, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    cache: 'no-store',
  })
  if (!response.ok) {
    const result = await response.json().catch(() => ({}))
    throw Object.assign(new Error(result.error || 'The study is temporarily unavailable. Please try again.'), {
      status: response.status, requestId: result.requestId,
    })
  }
  return response
}

export async function readStudyChat(response, consume) {
  if (!response.body) throw new Error('Feedback could not be loaded. Try again.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let ended = false
  const handle = line => {
    if (!line.trim()) return
    const frame = JSON.parse(line)
    if (frame.done) ended = true
    consume(frame)
    if (frame.error) throw Object.assign(new Error(frame.error), { requestId: frame.requestId })
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (buffer + value).split('\n')
      buffer = lines.pop()
      lines.forEach(handle)
    }
    handle(buffer)
    if (!ended) throw new Error('The feedback connection was interrupted. Try again.')
  } finally { await reader.cancel().catch(() => {}) }
}

export function getLocal(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') } catch { return null }
}
export function setLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true } catch { return false }
}
export function clearLocal(key) {
  try { localStorage.removeItem(key) } catch { /* The browser may block storage. */ }
}
export function clearStudyCache(sessionId) {
  if (!sessionId) return
  try {
    const prefix = 'promptlint:study:' + sessionId + ':'
    for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key)
  } catch { /* The browser may block storage. */ }
}

