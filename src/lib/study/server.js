import { studyDb } from './db.js'
import { assignmentFor, protocol, studyEntry } from './protocol.js'
import { matchAccessCode, matchDirectAccessCode, newToken, tokenHash, validParticipantCode, validUuid } from './access.js'
import { publicTask, tasks } from '../core.js'

export const cookieName = 'promptlint_study'
const errors = {
  auth: [401, 'Sign in with your study access code.'],
  login: [401, 'The participant ID or access code is incorrect.'],
  withdrawn: [403, 'This study session has ended.'],
  order: [403, 'Use the study link assigned to you.'],
  closed: [409, 'This stage has ended.'],
  attempt: [409, 'This task is no longer active.'],
  condition: [409, 'This feedback mode is unavailable for the current task.'],
  revision: [409, 'A more recent draft has already been saved.'],
  retry: [409, 'This request is no longer available for retry.'],
  action: [400, 'This study action is unavailable.'],
}
export function studyError(status, message) {
  return Object.assign(new Error(message), { status })
}

export function unwrap({ data, error }) {
  if (!error) return data
  const code = /^study:(\w+)$/.exec(error.message)?.[1]
  if (code && errors[code]) throw studyError(...errors[code])
  console.error('Study storage error', error.code)
  throw studyError(503, 'Study storage is temporarily unavailable. Please try again.')
}

export async function rpc(name, params) {
  return unwrap(await studyDb().rpc(name, params))
}

export function requestContext(request, value, tab) {
  if (!studyEntry(value)) throw studyError(404, 'This study link is invalid.')
  if (!validUuid(tab)) throw studyError(400, 'Reload this page to reconnect.')
  return { tab, token: readStudyToken(request) }
}

export function readStudyToken(request) {
  const token = request.headers.get('cookie')?.split(/;\s*/).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
  return /^[\w-]{43}$/.test(token || '') ? token : undefined
}

export function cookieHeader(request, token) {
  const secure = process.env.NODE_ENV === 'production' &&
    !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(request.url).hostname)
  return [cookieName + '=' + (token || ''), 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=' + (token ? 86400 : 0), secure && 'Secure'].filter(Boolean).join('; ')
}

export async function signIn(request, body) {
  if (body.consent !== true || body.consentVersion !== protocol.consentVersion) {
    throw studyError(400, 'Read the study information and check the consent box to continue.')
  }
  const participant = typeof body.participant === 'string' ? body.participant.trim().toUpperCase() : ''
  const code = typeof body.accessCode === 'string' ? body.accessCode.trim() : ''
  if (!validParticipantCode(participant) || !code || code.length > 128) throw studyError(...errors.login)
  const ip = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local'
  const allowed = await Promise.all([rpc('study_check_login_limit', { p_bucket: tokenHash('code:' + participant), p_limit: 12 }),
    rpc('study_check_login_limit', { p_bucket: tokenHash('network:' + ip), p_limit: 80 })])
  if (!allowed.every(Boolean)) throw studyError(429, 'Too many sign-in attempts. Try again in ten minutes.')
  const person = unwrap(await studyDb().from('study_participants').select('id,access_code,access_code_hash,status,assigned_order').eq('participant_code', participant).maybeSingle())
  const match = person?.access_code ? matchDirectAccessCode(code, person.access_code) : await matchAccessCode(code, person?.access_code_hash)
  if (!match || person?.status !== 'enabled') throw studyError(...errors.login)
  const saved = unwrap(await studyDb().from('study_sessions').select('assigned_order:assignment->>order')
    .eq('participant_id', person.id).neq('status', 'abandoned')
    .order('started_at', { ascending: false }).limit(1).maybeSingle())
  const order = Number(saved?.assigned_order ?? person.assigned_order)
  const assignment = assignmentFor(order)
  const token = newToken()
  assignment.tasks = Object.fromEntries(assignment.stages.filter(stage => stage.taskNumber).map(stage => {
    const task = stage.kind === 'demo' ? protocol.demo : tasks.find(item => item.number === stage.taskNumber)
    return [stage.taskNumber, publicTask(task)]
  }))
  await rpc('study_login', {
    p_participant: person.id, p_verified_hash: person.access_code ?? person.access_code_hash, p_order: order,
    p_version: protocol.version, p_assignment: assignment,
    p_consent_version: protocol.consentVersion, p_token_hash: tokenHash(token),
  })
  return token
}

export function command(context, action, payload = {}) {
  if (!context.token) throw studyError(...errors.auth)
  return rpc('study_session_action', { p_token: tokenHash(context.token),
    p_tab: context.tab, p_action: action, p_payload: payload })
}

