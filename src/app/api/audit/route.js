import { auditSchema, auditInstructions, auditInput, callOpenAI, normalizeFindings, scriptedAudit } from '../../../lib/core.js'
import { route, validatePrompt, fail, modelRequest } from '../../../lib/api.js'

export const runtime = 'nodejs'
export const maxDuration = 150
export const POST = route(async (b, request) => {
  const task = validatePrompt(b)
  if (!['live', 'scripted'].includes(b.mode)) fail('Choose live or scripted audit.')
  if (b.mode === 'scripted') return { findings: scriptedAudit(b.prompt, task), mode: 'scripted', model: null }
  return modelRequest(async () => {
    const ask = () => callOpenAI({ instructions: auditInstructions, input: auditInput(b.prompt, task), schema: auditSchema, effort: 'none', signal: request.signal })
    let result = await ask()
    let parsed
    try { parsed = JSON.parse(result.text) } catch { parsed = null }
    if (!parsed) {
      result = await ask()
      try { parsed = JSON.parse(result.text) } catch { fail('The model returned invalid JSON. Please audit again.', 502) }
    }
    return { findings: normalizeFindings(b.prompt, (parsed.findings || []).slice(0, 6)), mode: 'live', model: result.model, usage: result.usage, responseId: result.responseId }
  })
})
