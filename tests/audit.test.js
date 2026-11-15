import test from 'node:test'
import assert from 'node:assert/strict'
import { tasks, publicTask, scriptedAudit, normalizeFindings, auditInput, callOpenAI } from '../src/lib/core.js'
import { segmentsFor } from '../src/client-utils.js'
import { POST as audit } from '../src/app/api/audit/route.js'

test('each scored task starts with six scripted findings and practice with one', () => {
  for (const task of tasks) {
    const results = scriptedAudit(task.starterPrompt, task)
    assert.equal(results.length, task.number ? 6 : 1)
    for (const finding of results) assert.equal(task.starterPrompt.slice(finding.start, finding.end), finding.excerpt)
  }
})
test('public task and live model context omit ground-truth answers and scoring', () => {
  for (const task of tasks) {
    const exposed = JSON.stringify({ public: publicTask(task), model: auditInput(task.starterPrompt, task) })
    for (const key of ['referenceDecision', 'completeSpecification', 'resolutionChecklist', 'resolvedWhen', 'modelAssumption']) assert.equal(exposed.includes(key), false)
  }
})
test('exact repeated Unicode excerpts use correct JavaScript offsets', () => {
  const prompt = '🙂 short bio; short bio'
  const [result] = normalizeFindings(prompt, [{ excerpt: 'short bio', occurrence: 2, severity: 'orange', type: 'ambiguity', assumption: '500 characters.', question: 'How long?' }])
  assert.equal(result.start, prompt.lastIndexOf('short bio'))
  assert.equal(prompt.slice(result.start, result.end), 'short bio')
})
test('reject hallucinated anchors and invalid severities, retain unanchored gaps', () => {
  const finding = { excerpt: 'missing', occurrence: 1, severity: 'red', type: 'incompleteness', assumption: 'Assumed.', question: 'What?' }
  assert.throws(() => normalizeFindings('hello', [finding]), /outside your prompt/)
  assert.throws(() => normalizeFindings('missing', [{ ...finding, severity: 'blue' }]), /Invalid finding/)
  assert.equal(normalizeFindings('hello', [{ ...finding, excerpt: '' }])[0].start, null)
})
test('overlapping highlights never duplicate or remove text', () => {
  const prompt = 'abcdefghij'
  const parts = segmentsFor(prompt, [{ start: 1, end: 6 }, { start: 3, end: 8 }, { start: null, end: null }])
  assert.equal(parts.map(p => p.text).join(''), prompt)
  assert.equal(parts.find(p => p.start === 3).findings.length, 2)
})
function request(body, origin = 'http://localhost:3000') {
  return new Request('http://localhost:3000/api/audit', { method: 'POST', headers: { 'Content-Type': 'application/json', origin }, body: JSON.stringify(body) })
}
test('audit route validates task, mode, prompt and cross-origin requests', async () => {
  for (const b of [{ taskNumber: 999, prompt: 'hello', mode: 'scripted' }, { taskNumber: 1, prompt: '', mode: 'scripted' }, { taskNumber: 1, prompt: 'hello', mode: 'fake' }]) assert.equal((await audit(request(b))).status, 400)
  assert.equal((await audit(request({ taskNumber: 1, prompt: 'hello', mode: 'scripted' }, 'https://external.example'))).status, 403)
  const result = await audit(request({ taskNumber: 1, prompt: tasks[0].starterPrompt, mode: 'scripted' }))
  assert.equal(result.status, 200)
  assert.equal((await result.json()).findings.length, 6)
})
test('OpenAI adapter sends strict structured output and handles incomplete and quota responses', async () => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'test-placeholder'
  try {
    let payload
    const result = await callOpenAI({ instructions: 'Audit', input: { prompt: 'test' }, schema: { type: 'object' }, fetchImpl: async (_url, options) => {
      payload = JSON.parse(options.body)
      return Response.json({ status: 'completed', id: 'test', model: 'test-model', output: [{ content: [{ type: 'output_text', text: '{"findings":[]}' }] }] })
    } })
    assert.equal(result.text, '{"findings":[]}')
    assert.equal(payload.store, false)
    assert.equal(payload.text.format.strict, true)
    await assert.rejects(callOpenAI({ fetchImpl: async () => Response.json({}, { status: 429 }) }), /quota or rate limit/)
    await assert.rejects(callOpenAI({ fetchImpl: async () => Response.json({ status: 'incomplete' }) }), /did not complete/)
  } finally { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous }
})
