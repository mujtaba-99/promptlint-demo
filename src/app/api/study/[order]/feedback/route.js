import { POST as audit } from '../../../audit/route.js'
import { POST as chat } from '../../../chat/route.js'
import { parseBody } from '../../../../../lib/api.js'
import { validUuid } from '../../../../../lib/study/access.js'
import { protocol } from '../../../../../lib/study/protocol.js'
import { setStudyProviderContext } from '../../../../../lib/study/provider-context.js'
import { command, requestContext, rpc, studyError } from '../../../../../lib/study/server.js'

export const runtime = 'nodejs'
export const maxDuration = 300

const modelSettings = {
  highlights: ['gpt-6-luna', 'none'],
  details: ['gpt-6-luna', 'medium'],
  chat: ['gpt-6.1-terra', 'medium'],
}
const publicFailure = 'Feedback could not be loaded. Try again.'

function validate(body) {
  const { kind, stage, attemptId, messageId, revision, draftRevision, retryOf, text } = body
  if (!Object.hasOwn(modelSettings, kind) || !validUuid(attemptId) ||
      !Number.isInteger(stage) || stage < 0 || stage > 8 || (retryOf && !validUuid(retryOf))) {
    throw studyError(400, 'Invalid feedback request.')
  }
  if (kind === 'chat') {
    if (!validUuid(messageId) || (!retryOf && (typeof text !== 'string' || !text.trim() || text.length > 20000)) ||
      (draftRevision !== undefined && (!Number.isInteger(draftRevision) || draftRevision < 1 || draftRevision > 2147483647))) {
      throw studyError(400, 'Enter a valid prompt message.')
    }
  } else if (!Number.isInteger(revision) || revision < 1 || revision > 2147483647) {
    throw studyError(400, 'Save your prompt before requesting feedback.')
  }
  const [model, reasoning] = modelSettings[kind]
  return { kind, stage, attemptId, messageId, revision, draftRevision, retryOf, model, reasoning, text }
}

async function runRequest(context, input, signal, onFrame = () => {}) {
  const requestId = crypto.randomUUID()
  const saved = await command(context, 'model_begin', { ...input, requestId })
  if (!saved.requestId) throw studyError(409, 'This task has ended. Your saved work will be kept.')
  onFrame({ requestId, accepted: true })
  let firstAt = null
  let providerId = null
  let result
  const finish = (status, response, error) => rpc('study_finish_request', {
    p_request: requestId, p_status: status, p_response: response ?? null, p_error: error ?? null,
    p_first_at: firstAt, p_provider_id: providerId,
  })
  try {
    const request = new Request('http://localhost/api/' + (input.kind === 'chat' ? 'chat' : 'audit'), {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify({ prompt: saved.text, taskNumber: saved.taskNumber, mode: 'live',
        stage: input.kind === 'chat' ? undefined : input.kind, findings: saved.highlights ?? undefined }),
    })
    setStudyProviderContext(request, {
      task: saved.task || (saved.taskNumber === protocol.demo.number ? protocol.demo : undefined),
      onResponseId: id => { providerId = id },
      onFirstDelta: () => { firstAt ||= new Date().toISOString() },
    })
    const response = await (input.kind === 'chat' ? chat(request) : audit(request))
    if (!response.ok) throw new Error('Feedback provider request failed (' + response.status + ').')
    if (input.kind === 'chat') {
      const lines = new TextDecoderStream()
      const reader = response.body.pipeThrough(lines).getReader()
      let buffer = ''
      result = { findings: [], text: '' }
      function consume(line) {
        if (!line.trim()) return
        const frame = JSON.parse(line)
        if (frame.error) throw new Error('Feedback provider did not complete the request.')
        firstAt ||= new Date().toISOString()
        if (frame.finding) result.findings.push(frame.finding)
        if (frame.message) result.text += frame.message
        onFrame(frame)
      }
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          const complete = (buffer + value).split('\n')
          buffer = complete.pop()
          complete.forEach(consume)
        }
        consume(buffer)
      } finally { await reader.cancel().catch(() => {}) }
      if (!result.findings.length && !result.text) throw new Error('No feedback payload was received.')
    } else {
      result = await response.json()
      firstAt = new Date().toISOString()
      providerId = result.responseId
    }
    signal.throwIfAborted()
  } catch {
    const cancelled = signal.aborted
    const reason = cancelled ? 'Request cancelled.' : publicFailure
    if (cancelled && input.kind === 'chat') {
      await finish('failed', result, 'Feedback was interrupted. You can retry this message.')
    } else {
      await finish(cancelled ? 'cancelled' : 'failed', result, reason)
    }
    return { ok: false, requestId, cancelled }
  }
  await finish('succeeded', result)
  return { ok: true, requestId, result }
}

async function withRetry(context, input, signal, onFrame) {
  const first = await runRequest(context, input, signal, onFrame)
  if (first.ok || first.cancelled || input.retryOf) return first
  onFrame?.({ reset: true, automaticRetry: true })
  return runRequest(context, { ...input, retryOf: first.requestId }, signal, onFrame)
}

export async function POST(request, { params }) {
  try {
    const context = requestContext(request, (await params).order, request.headers.get('x-study-tab'))
    const body = validate(await parseBody(request))
    if (!context.token) throw studyError(401, 'Sign in with your study access code.')
    const headers = { 'Cache-Control': 'no-store' }
    if (body.kind !== 'chat') {
      const result = await withRetry(context, body, request.signal)
      return Response.json(result.ok ? { ...result.result, requestId: result.requestId } : { error: publicFailure, requestId: result.requestId },
        { status: result.ok ? 200 : 502, headers })
    }
    const controller = new AbortController()
    const signal = AbortSignal.any([request.signal, controller.signal])
    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      async start(output) {
        const write = frame => { if (!signal.aborted) output.enqueue(encoder.encode(JSON.stringify(frame) + '\n')) }
        try {
          const result = await withRetry(context, body, signal, write)
          if (!result.cancelled) write(result.ok ? { done: true, requestId: result.requestId } : { error: publicFailure, requestId: result.requestId })
        } catch (error) {
          write({ error: error.status ? error.message : 'The study could not save this response. Please try again.' })
        } finally {
          if (!controller.signal.aborted) output.close()
        }
      },
      cancel() { controller.abort() },
    })
    return new Response(stream, { headers: { ...headers, 'Content-Type': 'application/x-ndjson; charset=utf-8' } })
  } catch (error) {
    return Response.json({ error: error.status ? error.message : 'Feedback is temporarily unavailable.' }, { status: error.status || 503 })
  }
}

