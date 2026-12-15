import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { loadStudy } from './core.js'

export function fail(message, status = 400) { throw Object.assign(new Error(message), { status }) }
export const validId = id => typeof id === 'string' && /^[a-zA-Z0-9-]{10,80}$/.test(id)
export const dataPath = (...parts) => resolve(process.cwd(), 'data', ...parts)

export function validatePrompt(b, studyTask) {
  const task = studyTask?.number === b.taskNumber ? studyTask : loadStudy().tasks.find(t => t.number === b.taskNumber)
  if (!task) fail('Unknown task.')
  if (typeof b.prompt !== 'string' || !b.prompt.trim() || b.prompt.length > 20000) fail('Write a prompt of 1–20,000 characters.')
  return task
}

function loopback(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
}

export async function parseBody(request) {
  const origin = request.headers.get('origin')
  if (origin) {
    let sent
    try { sent = new URL(origin) } catch { fail('Cross-origin requests are not allowed.', 403) }
    const received = new URL(request.url)
    const same = sent.origin === received.origin || (sent.protocol === received.protocol && sent.port === received.port && loopback(sent.hostname) && loopback(received.hostname))
    if (!same) fail('Cross-origin requests are not allowed.', 403)
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) fail('Use application/json.', 415)
  if (!request.body) fail('Missing request body.')
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 1024 * 1024) { await reader.cancel(); fail('Request too large.', 413) }
    chunks.push(value)
  }
  let body
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { fail('Invalid JSON.') }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Expected a JSON object.')
  return body
}

export function route(handler) {
  return async request => {
    try { return Response.json(await handler(await parseBody(request), request), { headers: { 'Cache-Control': 'no-store' } }) }
    catch (error) {
      return Response.json({ error: error.name === 'TimeoutError' ? 'OpenAI timed out. Please try again.' : error.code ? 'Could not read or save local data.' : error.message || 'Request failed.' }, { status: error.status || 502 })
    }
  }
}

// Shared within this local Next.js process, including across route modules.
export async function modelRequest(callback) {
  const state = globalThis.__promptlintRequests ||= { active: 0 }
  if (state.active >= 2) fail('Two model requests are already running. Please wait.', 429)
  state.active++
  try { return await callback() } finally { state.active-- }
}

export async function saveSubmission(b) {
  validatePrompt(b)
  if (!validId(b.id) || !['promptlint', 'baseline', 'manual'].includes(b.condition) || !['live', 'scripted'].includes(b.mode)) fail('Invalid submission metadata.')
  if (b.ratings != null && !['mentalDemand', 'effort', 'frustration', 'satisfaction'].every(k => Number.isInteger(b.ratings[k]) && b.ratings[k] >= 0 && b.ratings[k] <= 100)) fail('Ratings must be integers from 0 to 100.')
  if (!Array.isArray(b.events) || b.events.length > 2000) fail('Invalid session log.')
  const record = {
    id: b.id, schemaVersion: 1, taskNumber: b.taskNumber, prompt: b.prompt,
    participant: typeof b.participant === 'string' ? b.participant.slice(0, 80) : '',
    trial: b.trial, condition: b.condition, mode: b.mode,
    submittedAt: b.submittedAt, firstEditAt: b.firstEditAt || null,
    elapsedMs: b.firstEditAt && Number.isFinite(Date.parse(b.submittedAt) - Date.parse(b.firstEditAt)) ? Math.max(0, Date.parse(b.submittedAt) - Date.parse(b.firstEditAt)) : null,
    ratings: b.ratings ?? null, events: b.events, audits: b.audits,
    savedAt: new Date().toISOString(),
  }
  await mkdir(dataPath('submissions'), { recursive: true })
  try { await writeFile(dataPath('submissions', `${b.id}.json`), JSON.stringify(record, null, 2), { flag: 'wx' }) }
  catch (error) {
    if (error.code !== 'EEXIST') throw error
    return JSON.parse(await readFile(dataPath('submissions', `${b.id}.json`), 'utf8'))
  }
  return record
}

export async function getSubmission(id) {
  if (!validId(id)) fail('Submit your prompt before generating code.')
  try { return JSON.parse(await readFile(dataPath('submissions', `${id}.json`), 'utf8')) }
  catch { fail('Submission not found.', 404) }
}
