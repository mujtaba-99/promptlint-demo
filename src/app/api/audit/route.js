import { auditSchema, auditInstructions, auditInput, callOpenAI, normalizeFindings, scriptedAudit } from '../../../lib/core.js'
import { route, validatePrompt, fail, modelRequest } from '../../../lib/api.js'

export const runtime = 'nodejs'
export const maxDuration = 150
export const POST = route(async b => {
  const task = validatePrompt(b)
  if (!['live', 'scripted'].includes(b.mode)) fail('Choose live or scripted audit.')
  if (b.mode === 'scripted') return { findings: scriptedAudit(b.prompt, task), mode: 'scripted', model: null }
  return modelRequest(async () => {
    const result = await callOpenAI({ instructions: auditInstructions, input: auditInput(b.prompt, task), schema: auditSchema })
    let parsed
    try { parsed = JSON.parse(result.text) } catch { fail('The model returned invalid JSON. Please audit again.', 502) }
    return { findings: normalizeFindings(b.prompt, parsed.findings), mode: 'live', model: result.model, usage: result.usage, responseId: result.responseId }
  })
})
