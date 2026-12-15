import { auditSchema, auditInstructions, auditInput, callOpenAI, normalizeFindings, scriptedAudit } from '../../../lib/core.js'
import { route, validatePrompt, fail, modelRequest } from '../../../lib/api.js'
import { anchorHighlights, detailRules, detailSchema, detailTargets, highlightRules, highlightSchema, indexedWords, inlineModel } from '../../../lib/inline-audit.js'
import { studyProviderContext } from '../../../lib/study/provider-context.js'

export const runtime = 'nodejs'
export const maxDuration = 150

async function structuredAudit(options, listKey, attempts) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const { text, ...metadata } = await callOpenAI(options)
    let parsed
    try { parsed = JSON.parse(text) } catch { continue }
    if (Array.isArray(parsed?.[listKey])) return { items: parsed[listKey], metadata }
  }
  fail('The model returned invalid feedback. Please try again.', 502)
}

export const POST = route(async (b, request) => {
  const study = studyProviderContext(request)
  const task = validatePrompt(b, study?.task)
  const attempts = study ? 1 : 2
  if (!['live', 'scripted'].includes(b.mode)) fail('Choose live or scripted audit.')
  if (b.stage !== undefined && (b.mode !== 'live' || !['highlights', 'details'].includes(b.stage))) fail('Invalid inline audit stage.')
  if (b.mode === 'scripted') return { findings: scriptedAudit(b.prompt, task), mode: 'scripted', model: null }
  if (b.stage === 'highlights') {
    const words = indexedWords(b.prompt)
    return modelRequest(async () => {
      const input = { ...auditInput(b.prompt, task), indexedWords: words.map(({ text }, i) => [i + 1, text]) }
      const { items, metadata } = await structuredAudit({
        instructions: highlightRules, input, schema: highlightSchema, model: inlineModel,
        effort: 'none', maxOutputTokens: 512, signal: request.signal,
      }, 'findings', attempts)
      return { findings: anchorHighlights(b.prompt, words, items), mode: 'live', ...metadata }
    })
  }
  if (b.stage === 'details') {
    const targets = detailTargets(b.prompt, b.findings)
    if (!targets) fail('Invalid inline highlights.')
    return modelRequest(async () => {
      const { items, metadata } = await structuredAudit({
        instructions: detailRules, input: { ...auditInput(b.prompt, task), targets },
        schema: detailSchema, model: inlineModel, effort: 'medium', signal: request.signal,
      }, 'details', attempts)
      const ordered = targets.map(target => items.find(detail => detail?.id === target.id && detail.question?.trim()))
      if (ordered.some(item => !item)) fail('Some explanations could not be loaded. Try again.', 502)
      return { details: ordered, ...metadata }
    })
  }
  return modelRequest(async () => {
    const { items, metadata } = await structuredAudit({
      instructions: auditInstructions, input: auditInput(b.prompt, task), schema: auditSchema, effort: 'none', signal: request.signal,
    }, 'findings', attempts)
    return { findings: normalizeFindings(b.prompt, items.slice(0, 6)), mode: 'live', ...metadata }
  })
})
