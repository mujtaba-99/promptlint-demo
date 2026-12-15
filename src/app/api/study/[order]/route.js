import { parseBody } from '../../../../lib/api.js'
import { publicTask, tasks } from '../../../../lib/core.js'
import { protocol, validatedAnswers } from '../../../../lib/study/protocol.js'
import { command, cookieHeader, requestContext, signIn, studyError } from '../../../../lib/study/server.js'
import { validUuid } from '../../../../lib/study/access.js'

export const runtime = 'nodejs'

const eventTypes = new Set([
  'completion_control_clicked', 'submission_confirmation_cancelled', 'submission_confirmation_accepted',
  'feedback_opened', 'audit_rendered', 'feedback_retry_clicked', 'demo_instructions_viewed',
])
const incidentTypes = new Set(['offline', 'offline_draft_recovery', 'replay_unavailable', 'storage_unavailable'])

function present(state) {
  if (!state.stage?.taskNumber || state.task) return state
  const task = state.stage.taskNumber === protocol.demo.number ? protocol.demo : tasks.find(t => t.number === state.stage.taskNumber)
  return { ...state, task: publicTask(task) }
}

function json(data, options = {}) {
  return Response.json(data, { ...options, headers: { 'Cache-Control': 'no-store', ...options.headers } })
}

function failure(error) {
  return json({ error: error.status ? error.message : 'The study could not save your progress. Please try again.' }, { status: error.status || 500 })
}

function stageFrom(body) {
  if (!Number.isInteger(body.stage) || body.stage < 0 || body.stage > 8) throw studyError(400, 'The study stage is invalid.')
  return body.stage
}
function revisionFrom(body, min = 1) {
  if (!Number.isInteger(body.revision) || body.revision < min || body.revision > 2147483647) throw studyError(400, 'The draft version is invalid.')
  return body.revision
}
function attemptFrom(body) {
  if (!validUuid(body.attemptId)) throw studyError(400, 'The task is invalid.')
  return body.attemptId
}

export async function GET(request, { params }) {
  try {
    const context = requestContext(request, (await params).order, request.headers.get('x-study-tab'))
    return json(present(await command(context, 'sync')))
  } catch (error) { return failure(error) }
}

export async function POST(request, { params }) {
  try {
    const body = await parseBody(request)
    let context = requestContext(request, (await params).order, request.headers.get('x-study-tab'))
    const action = body.action
    if (action === 'login') {
      const token = await signIn(request, context.order, body)
      context = { ...context, token }
      return json(present(await command(context, 'sync')), { headers: { 'Set-Cookie': cookieHeader(request, token) } })
    }
    if (action === 'logout' || action === 'withdraw') {
      const result = await command(context, action)
      return json(result, { headers: { 'Set-Cookie': cookieHeader(request) } })
    }
    if (action === 'replay') {
      if (typeof body.id !== 'string' || !/^[\w-]{1,100}$/.test(body.id) || !['requested','active','unavailable'].includes(body.status)) {
        throw studyError(400, 'Invalid recording status.')
      }
      return json(await command(context, action, { id: body.id, status: body.status }))
    }
    if (action === 'incident') {
      if (!incidentTypes.has(body.kind)) throw studyError(400, 'Invalid incident.')
      const revision = body.revision === undefined ? undefined : revisionFrom(body)
      return json(await command(context, action, { kind: body.kind, attemptId: body.attemptId ? attemptFrom(body) : null, revision }))
    }
    if (action === 'event') {
      if (!Array.isArray(body.events) || body.events.length > 100) throw studyError(400, 'Invalid study events.')
      const events = body.events.map(event => {
        if (!validUuid(event?.id) || !eventTypes.has(event.type)) throw studyError(400, 'Invalid study event.')
        const at = typeof event.at === 'string' && Number.isFinite(Date.parse(event.at)) ? new Date(event.at).toISOString() : null
        const ids = typeof event.metadata?.findingIds === 'string' && /^[\d,]{1,40}$/.test(event.metadata.findingIds) ? event.metadata.findingIds : undefined
        const requestId = validUuid(event.metadata?.requestId) ? event.metadata.requestId : undefined
        const renderedPrompt = event.type === 'audit_rendered' && requestId &&
          typeof event.renderedPrompt === 'string' && event.renderedPrompt.length <= 20000 ? event.renderedPrompt : undefined
        return { id: event.id, type: event.type, at, metadata: { findingIds: ids, requestId }, renderedPrompt }
      })
      return json(await command(context, action, { attemptId: body.attemptId ? attemptFrom(body) : null, events }))
    }
    const stage = stageFrom(body)
    if (action === 'start') return json(present(await command(context, action, { stage })))
    if (action === 'survey_save' || action === 'survey_submit') {
      const state = await command(context, 'sync')
      if (state.stageIndex !== stage || state.stage?.kind !== 'survey') return json(present(state))
      const answers = validatedAnswers(state.questions, body.answers, action === 'survey_submit')
      if (!answers) throw studyError(400, 'Answer the required survey questions before continuing.')
      return json(present(await command(context, action, { stage, answers, revision: revisionFrom(body) })))
    }
    const attemptId = attemptFrom(body)
    if (action === 'save') {
      if (typeof body.text !== 'string' || body.text.length > 20000) throw studyError(400, 'The prompt is too long.')
      return json(present(await command(context, action, { stage, attemptId, text: body.text, revision: revisionFrom(body) })))
    }
    if (action === 'submit' || action === 'next') {
      const revision = body.revision === undefined ? undefined : revisionFrom(body, 0)
      const messageId = body.messageId
      if (messageId !== undefined && !validUuid(messageId)) throw studyError(400, 'The final message is invalid.')
      return json(present(await command(context, action, { stage, attemptId, revision, messageId })))
    }
    throw studyError(400, 'This study action is unavailable.')
  } catch (error) { return failure(error) }
}

