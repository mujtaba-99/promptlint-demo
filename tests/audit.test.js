import test from 'node:test'
import assert from 'node:assert/strict'
import { tasks, publicTask, scriptedAudit, normalizeFindings, callOpenAI } from '../src/lib/core.js'
import { segmentsFor } from '../src/client-utils.js'
import { POST as audit } from '../src/app/api/audit/route.js'
import { GET as config } from '../src/app/api/config/route.js'
import { POST as chat } from '../src/app/api/chat/route.js'
import { anchorHighlights, indexedWords } from '../src/lib/inline-audit.js'

test('the task catalog and config endpoint contain all four written tasks', async () => {
  assert.deepEqual(tasks.map(task => [task.number, task.group]), [[4, 'written'], [5, 'written'], [6, 'written'], [7, 'written']])
  const result = await config().json()
  assert.deepEqual(result.tasks.map(task => task.name), ['Bill splitting', 'Study room booking', 'Library borrowing', 'Event registration'])
})
test('scripted auditing supports written tasks with no scripted findings', () => {
  for (const task of tasks) assert.deepEqual(scriptedAudit('Describe the application.', task), [])
})
test('public task omits ground-truth answers and scoring', () => {
  for (const task of tasks) {
    const exposed = JSON.stringify(publicTask(task))
    for (const key of ['referenceDecision', 'completeSpecification', 'resolutionChecklist', 'resolvedWhen', 'modelAssumption']) assert.equal(exposed.includes(key), false)
  }
})
test('exact repeated Unicode excerpts use correct JavaScript offsets', () => {
  const prompt = '🙂 short bio; short bio'
  const [result] = normalizeFindings(prompt, [{ excerpt: 'short bio', occurrence: 2, severity: 'orange', type: 'ambiguity', assumption: '500 characters.', question: 'How long?' }])
  assert.equal(result.start, prompt.lastIndexOf('short bio'))
  assert.equal(prompt.slice(result.start, result.end), 'short bio')
})
test('a quote that is not exact still anchors inside the prompt', () => {
  const finding = { excerpt: 'missing', occurrence: 1, type: 'incompleteness', assumption: 'Assumed.', question: 'What?', topic: 'Recording expenses' }
  const prompt = 'Hello world. More text follows here today.'
  const [opened] = normalizeFindings(prompt, [finding])
  assert.equal(prompt.slice(opened.start, opened.end), opened.excerpt)
  assert.equal(opened.excerpt, 'Hello world.')
  const shifted = normalizeFindings('Book a room once', [{ excerpt: 'book a room', occurrence: 4, type: 'ambiguity', assumption: '', question: 'Who books?' }])[0]
  assert.equal(shifted.excerpt, 'Book a room')
  const partial = normalizeFindings('Users search through list of rooms', [{ excerpt: 'search through the list of rooms', occurrence: 1, type: 'incompleteness', assumption: '', question: 'Which rooms?' }])[0]
  assert.equal(partial.excerpt, 'list of rooms')
  assert.throws(() => normalizeFindings('missing', [{ ...finding, type: 'blue' }]), /Invalid finding/)
})
test('overlapping highlights share one range and neighboring highlights stay separate', () => {
  const prompt = 'abcdefghijkl'
  const first = { start: 1, end: 4 }
  const second = { start: 3, end: 6 }
  const third = { start: 5, end: 8 }
  const neighbor = { start: 8, end: 10 }
  const parts = segmentsFor(prompt, [third, second, first, neighbor, { start: null, end: null }])
  assert.equal(parts.map(p => p.text).join(''), prompt)
  assert.deepEqual(parts.filter(p => p.findings.length), [
    { start: 1, text: 'bcdefgh', findings: [first, second, third] },
    { start: 8, text: 'ij', findings: [neighbor] },
  ])
})
function request(body, origin = 'http://localhost:3000') {
  return new Request('http://localhost:3000/api/audit', { method: 'POST', headers: { 'Content-Type': 'application/json', origin }, body: JSON.stringify(body) })
}
test('audit route validates task, mode, prompt and cross-origin requests', async () => {
  for (const b of [{ taskNumber: 1, prompt: 'hello', mode: 'scripted' }, { taskNumber: 5, prompt: '', mode: 'scripted' }, { taskNumber: 5, prompt: 'hello', mode: 'fake' }]) assert.equal((await audit(request(b))).status, 400)
  assert.equal((await audit(request({ taskNumber: 5, prompt: 'hello', mode: 'scripted' }, 'https://external.example'))).status, 403)
  const result = await audit(request({ taskNumber: 5, prompt: 'Build a booking app.', mode: 'scripted' }))
  assert.equal(result.status, 200)
  assert.deepEqual((await result.json()).findings, [])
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

test('live inline audits use Luna for indexed highlights, then for the requested details', async t => {
  let malformed = false
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const payload = JSON.parse(options.body)
    calls.push(payload)
    const data = payload.reasoning.effort === 'none'
      ? { findings: [
        { firstWord: 4, wordCount: 1, type: 'ambiguity' },
        { firstWord: 1, wordCount: 99, type: 'inconsistency' },
        { firstWord: 5, wordCount: 2, type: 'incompleteness' },
      ] }
      : { details: [
        { id: 2, topic: 'Repeat bookings', question: 'Can students book the same room again?' },
        { id: 1, topic: 'Booking eligibility', question: 'Who may book a room?' },
      ] }
    const text = malformed ? '{invalid' : JSON.stringify(data)
    malformed = false
    return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text }] }] })
  })
  const calls = []
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'test-placeholder'
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previous
  })
  const body = { taskNumber: 5, prompt: '🙂 Book a room. Book again.', mode: 'live' }
  const scan = await audit(request({ ...body, stage: 'highlights' }))
  assert.equal(scan.status, 200)
  const { findings } = await scan.json()
  assert.deepEqual(findings, [
    { id: 1, type: 'ambiguity', start: 10, end: 15 },
    { id: 2, type: 'incompleteness', start: 16, end: 27 },
  ])
  assert.equal(calls.length, 1)
  assert.match(calls[0].instructions, /Each finding must relate to the quoted or highlighted text and the behavior it describes/)
  assert.equal(calls[0].model, 'gpt-6-luna')
  assert.equal(calls[0].reasoning.effort, 'none')
  assert.equal(calls[0].max_output_tokens, 512)
  const highlightInput = JSON.parse(calls[0].input)
  assert.deepEqual(Object.keys(highlightInput).sort(), ['indexedWords', 'userPrompt'])
  assert.equal(highlightInput.userPrompt, body.prompt)
  assert.deepEqual(highlightInput.indexedWords[3], [4, 'room.'])

  const invalid = await audit(request({ ...body, stage: 'details', findings: [{ ...findings[0], end: 99 }] }))
  assert.equal(invalid.status, 400)
  const stringId = await audit(request({ ...body, stage: 'details', findings: [{ ...findings[0], id: '1' }] }))
  assert.equal(stringId.status, 400)
  assert.equal(calls.length, 1)

  const detail = await audit(request({ ...body, stage: 'details', findings }))
  assert.equal(detail.status, 200)
  assert.deepEqual((await detail.json()).details.map(item => [item.id, item.topic]), [[1, 'Booking eligibility'], [2, 'Repeat bookings']])
  assert.equal(calls.length, 2)
  assert.equal(calls[1].model, 'gpt-6-luna')
  assert.equal(calls[1].reasoning.effort, 'medium')
  const detailInput = JSON.parse(calls[1].input)
  assert.deepEqual(Object.keys(detailInput).sort(), ['targets', 'userPrompt'])
  assert.equal(detailInput.userPrompt, body.prompt)
  assert.deepEqual(detailInput.targets.map(item => item.id), [1, 2])
  assert.deepEqual(detailInput.targets.map(({ excerpt, start, end }) => [excerpt, start, end]), [
    ['room.', 10, 15],
    ['Book again.', 16, 27],
  ])
  malformed = true
  const retried = await audit(request({ ...body, stage: 'highlights' }))
  assert.deepEqual((await retried.json()).findings, findings)
  assert.equal(calls.length, 4)
})

test('inline highlights discard oversized spans, multiline spans, and lone connectors', () => {
  const prompt = 'Add a list of bookings.\nLet students fix it.'
  const words = indexedWords(prompt)
  const ranges = [[1, 9], [3, 3], [4, 1], [5, 3], [8, 2]]
  const findings = anchorHighlights(prompt, words, ranges.map(([firstWord, wordCount]) => ({
    firstWord, wordCount, type: 'ambiguity',
  })))
  assert.deepEqual(findings.map(({ start, end }) => prompt.slice(start, end)), ['list of bookings.', 'fix it.'])
})

test('inline highlights accept a valid span covering a short prompt', () => {
  const prompt = 'User enters the bill'
  const findings = anchorHighlights(prompt, indexedWords(prompt), [
    { firstWord: 1, wordCount: 4, type: 'incompleteness' },
  ])
  assert.deepEqual(findings, [{ id: 1, type: 'incompleteness', start: 0, end: prompt.length }])
})

test('inline anchoring preserves all three model categories without inventing findings for an empty response', () => {
  const prompt = 'Students can manage bookings and receive a reminder.'
  const words = indexedWords(prompt)
  const types = ['ambiguity', 'incompleteness', 'inconsistency']
  const findings = anchorHighlights(prompt, words, types.map(type => ({ firstWord: 3, wordCount: 2, type })))
  assert.deepEqual(findings.map(finding => finding.type), types)
  assert.deepEqual(anchorHighlights(prompt, words, []), [])
})

test('chat streams detailed findings and distinguishes empty results from interrupted streams', async t => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'test-placeholder'
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previous
  })
  const findings = [
    { type: 'ambiguity', topic: 'Booking changes', explanation: 'Managing a booking could mean viewing it or rescheduling it. A student whose plans change would have different options in each case.', question: 'Which changes are allowed?' },
    { type: 'incompleteness', topic: 'Booking conflicts', explanation: 'The prompt gives no rule for overlapping bookings. Two groups could arrive expecting to use the same room.', question: 'What happens if two bookings overlap?' },
  ].map(item => ({ ...item, excerpt: 'manage bookings', occurrence: 1, assumption: '' }))
  let payload = JSON.stringify({ findings })
  let endType = 'response.completed'
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const request = JSON.parse(options.body)
    assert.equal(request.model, 'gpt-6.1-terra')
    assert.equal(request.reasoning.effort, 'medium')
    assert.deepEqual(JSON.parse(request.input), { userPrompt: 'Students can manage bookings' })
    assert.match(request.instructions, /Each finding must relate to the quoted or highlighted text and the behavior it describes/)
    assert.match(request.instructions, /one focused clarification question/)
    assert.match(request.instructions, /explanation field for two or three sentences/)
    assert.ok(request.text.format.schema.properties.findings.items.required.includes('explanation'))
    const events = [payload.slice(0, 32), payload.slice(32)].filter(Boolean)
      .map(delta => ({ type: 'response.output_text.delta', delta }))
    if (endType) events.push({ type: endType })
    return new Response(
      events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
    )
  })
  const chatRequest = accept => new Request('http://localhost:3000/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: accept },
    body: JSON.stringify({ prompt: 'Students can manage bookings', taskNumber: 5, mode: 'live' }),
  })
  const structured = await chat(chatRequest('application/x-ndjson'))
  assert.match(structured.headers.get('content-type'), /application\/x-ndjson/)
  const rows = (await structured.text()).trim().split('\n').map(line => JSON.parse(line).finding)
  assert.deepEqual(rows.map(({ type, excerpt }) => [type, excerpt]), [
    ['ambiguity', 'manage bookings'],
    ['incompleteness', 'manage bookings'],
  ])
  assert.deepEqual(rows.map(({ question }) => question), findings.map(item => item.question))
  assert.deepEqual(rows.map(({ explanation }) => explanation), findings.map(item => item.explanation))
  const legacy = await chat(chatRequest('text/plain'))
  assert.match(legacy.headers.get('content-type'), /text\/plain/)
  const legacyText = await legacy.text()
  assert.match(legacyText, /\[\[manage bookings\]\]/)
  assert.ok(legacyText.includes(`{{${findings[0].topic}}}\n${findings[0].explanation}\n${findings[0].question}`))

  payload = '{"findings":[]}'
  const message = async () => JSON.parse(await (await chat(chatRequest('application/x-ndjson'))).text()).message
  assert.equal(await message(), 'No open decisions in this prompt.')
  endType = 'response.incomplete'
  assert.match(await message(), /did not complete/)
  endType = null
  assert.match(await message(), /stream ended early/)
  endType = 'response.completed'
  payload = '{"findings":['
  assert.match(await message(), /invalid feedback/)
})
