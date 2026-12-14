import { auditSchema, auditInstructions, auditInput, callOpenAI, normalizeFindings, scriptedAudit } from '../../../lib/core.js'
import { route, validatePrompt, fail, modelRequest } from '../../../lib/api.js'
import { anchorHighlights, detailRules, detailSchema, detailTargets, highlightRules, highlightSchema, indexedWords, inlineModel } from '../../../lib/inline-audit.js'

export const runtime = 'nodejs'
export const maxDuration = 150
export const POST = route(async (b, request) => {
  const task = validatePrompt(b)
  if (!['live', 'scripted'].includes(b.mode)) fail('Choose live or scripted audit.')
  if (b.stage !== undefined && (b.mode !== 'live' || !['highlights', 'details'].includes(b.stage))) fail('Invalid inline audit stage.')
  if (b.mode === 'scripted') return { findings: scriptedAudit(b.prompt, task), mode: 'scripted', model: null }
  if (b.stage === 'highlights') {
    const words = indexedWords(b.prompt)
    return modelRequest(async () => {
      const input = { ...auditInput(b.prompt, task), indexedWords: words.map(({ text }, i) => [i + 1, text]) }
      const { text, ...metadata } = await callOpenAI({
        instructions: highlightRules, input, schema: highlightSchema, model: inlineModel,
        effort: 'none', maxOutputTokens: 512, signal: request.signal,
      })
      return { findings: anchorHighlights(b.prompt, words, JSON.parse(text).findings), mode: 'live', ...metadata }
    })
  }
  if (b.stage === 'details') {
    const targets = detailTargets(b.prompt, b.findings)
    if (!targets) fail('Invalid inline highlights.')
    return modelRequest(async () => {
      const { text, ...metadata } = await callOpenAI({
        instructions: detailRules, input: { ...auditInput(b.prompt, task), targets },
        schema: detailSchema, model: inlineModel, effort: 'medium', signal: request.signal,
      })
      const { details } = JSON.parse(text)
      const ordered = targets.map(target => details.find(detail => detail.id === target.id && detail.question.trim()))
      if (ordered.some(item => !item)) fail('Some explanations could not be loaded. Try again.', 502)
      return { details: ordered, ...metadata }
    })
  }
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
