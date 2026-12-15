import { auditSchema, auditInstructions, auditInput, normalizeFindings, openAIDeltas } from '../../../lib/core.js'
import { parseBody, validatePrompt, modelRequest } from '../../../lib/api.js'
import { studyProviderContext } from '../../../lib/study/provider-context.js'

export const runtime = 'nodejs'
export const maxDuration = 150

const auditFindings = auditSchema.properties.findings
const chatSchema = {
  ...auditSchema,
  properties: {
    findings: {
      ...auditFindings,
      items: {
        ...auditFindings.items,
        required: [...auditFindings.items.required, 'explanation'],
        properties: {
          ...auditFindings.items.properties,
          explanation: { type: 'string' },
        },
      },
    },
  },
}

const chatInstructions = `${auditInstructions}

For each finding, use the explanation field for two or three sentences. Describe the specific gap, ambiguity, or conflict and explain why it matters for someone using the app. Use a concrete example from the scenario or show how two plausible interpretations would lead to different behavior. Preserve what the user already specified. Then use the question field to ask what the user wants the app to do. Avoid repeating the question, deciding on the user's behalf, or adding optional features just to make the response longer.`

function completeFindings(text) {
  const key = text.indexOf('"findings"')
  const start = key < 0 ? -1 : text.indexOf('[', key)
  if (start < 0) return []
  const found = []
  let i = start + 1
  while (i < text.length && found.length < 6) {
    while (i < text.length && /[\s,]/.test(text[i])) i++
    if (i >= text.length || text[i] === ']') break
    if (text[i] !== '{') break
    let depth = 0
    let inString = false
    let escaped = false
    const begin = i
    let closed = false
    for (; i < text.length; i++) {
      const char = text[i]
      if (inString) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') inString = false
      } else if (char === '"') inString = true
      else if (char === '{') depth++
      else if (char === '}') {
        depth--
        if (depth === 0) {
          i++
          closed = true
          try { found.push(JSON.parse(text.slice(begin, i))) } catch { return found }
          break
        }
      }
    }
    if (!closed) break
  }
  return found
}

function feedbackText(findings) {
  let shownExcerpt = ''
  return findings.map(item => {
    const question = typeof item.question === 'string' ? item.question.trim() : ''
    const topic = typeof item.topic === 'string' ? item.topic.trim() : ''
    const excerpt = typeof item.excerpt === 'string' ? item.excerpt.trim().replaceAll('[[', '').replaceAll(']]', '') : ''
    if (!question) return ''
    const quote = excerpt && excerpt !== shownExcerpt ? `[[${excerpt}]]` : ''
    if (excerpt) shownExcerpt = excerpt
    return [quote, topic ? `{{${topic.replaceAll('{{', '').replaceAll('}}', '')}}}` : '', item.explanation, question].filter(Boolean).join('\n')
  }).filter(Boolean).join('\n\n')
}

export async function POST(request) {
  try {
    const body = await parseBody(request)
    const study = studyProviderContext(request)
    const task = validatePrompt(body, study?.task)
    const structured = request.headers.get('accept')?.includes('application/x-ndjson')
    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      async start(controller) {
        let shown = ''
        let sent = 0
        const write = value => controller.enqueue(encoder.encode(value))
        const sendMessage = message => write(structured ? JSON.stringify({ message }) + '\n' : message)
        try {
          await modelRequest(async () => {
            let raw = ''
            for await (const delta of openAIDeltas({
              instructions: chatInstructions, input: auditInput(body.prompt, task), schema: chatSchema,
              model: 'gpt-6.1-terra', effort: 'high', signal: request.signal, onResponseId: study?.onResponseId,
            })) {
              if (!raw) study?.onFirstDelta?.()
              raw += delta
              const findings = completeFindings(raw)
              if (structured) {
                for (; sent < findings.length; sent++) {
                  const [item] = normalizeFindings(body.prompt, [findings[sent]])
                  const { type, excerpt, topic, explanation, question } = item
                  write(JSON.stringify({ finding: { id: sent + 1, type, excerpt, topic, explanation, question } }) + '\n')
                }
                continue
              }
              const text = feedbackText(findings)
              if (text.length > shown.length && text.startsWith(shown)) {
                controller.enqueue(encoder.encode(text.slice(shown.length)))
                shown = text
              }
            }
            let result
            try { result = JSON.parse(raw) } catch { /* Validate the final payload below. */ }
            if (!Array.isArray(result?.findings) || (result.findings.length && !shown && !sent)) {
              throw new Error('The model returned invalid feedback. Please try again.')
            }
            if (result.findings.length === 0) sendMessage('No open decisions in this prompt.')
          })
        } catch (error) {
          if (error.name !== 'AbortError') {
            const message = `${shown ? '\n\n' : ''}${error.message || 'The audit failed. Please try again.'}`
            if (structured && study) write(JSON.stringify({ error: message }) + '\n')
            else sendMessage(message)
          }
        } finally { controller.close() }
      },
    })
    const format = structured ? 'application/x-ndjson' : 'text/plain'
    return new Response(stream, { headers: { 'Content-Type': format + '; charset=utf-8', 'Cache-Control': 'no-store' } })
  } catch (error) {
    return Response.json({ error: error.message || 'Request failed. Please try again.' }, { status: error.status || 502, headers: { 'Cache-Control': 'no-store' } })
  }
}
