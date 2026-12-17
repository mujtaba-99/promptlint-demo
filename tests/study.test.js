import test from 'node:test'
import assert from 'node:assert/strict'
import { assignmentFor, protocol, studyEntry, studyLinkCount, validatedAnswers } from '../src/lib/study/protocol.js'
import { hashAccessCode, matchAccessCode, matchDirectAccessCode, newAccessCode } from '../src/lib/study/access.js'
import { createStudyDatabase, studyTestRpc, studyDbResponse } from './fixtures/study-db.js'
import { GET, POST } from '../src/app/api/study/[order]/route.js'
import { POST as feedback } from '../src/app/api/study/[order]/feedback/route.js'

const fill = items => Object.fromEntries(items.filter(i => !i.optional).map(item => [
  item.id, item.type === 'comparison_choice' ? 'no_clear_preference' : item.type === 'tlx' ? 50 : item.na ? 'na' : 4,
]))
test('provisioned direct access codes contain six letters and digits', () => {
  const code = newAccessCode()
  assert.match(code, /^[A-Z0-9]{6}$/)
  assert.match(code, /[A-Z]/)
  assert.match(code, /[0-9]/)
  assert.equal(matchDirectAccessCode(code.toLowerCase(), code), true)
  assert.equal(matchDirectAccessCode('ABCDEF', code), false)
})
test('eight study orders balance task position, condition, and immediate transitions', () => {
  const summaries = [new Map(), new Map(), new Map()]
  for (let order = 1; order <= 8; order++) {
    const { stages } = assignmentFor(order)
    assert.deepEqual(stages.map(s => s.kind), ['demo','task','task','survey','demo','task','task','survey','survey'])
    const tasks = stages.filter(stage => stage.kind === 'task')
    assert.equal(new Set(tasks.map(s => s.taskNumber)).size, 4)
    assert.deepEqual(tasks.map(s => s.condition), order <= 4 ? ['A','A','B','B'] : ['B','B','A','A'])
    for (const [i, task] of tasks.entries()) {
      const keys = [task.taskNumber + ':' + task.position, task.taskNumber + ':' + task.condition,
        i > 0 && tasks[i - 1].taskNumber + ':' + task.taskNumber]
      keys.forEach((key, j) => { if (key) summaries[j].set(key, (summaries[j].get(key) || 0) + 1) })
    }
  }
  assert.deepEqual(summaries.map(map => [map.size,[...new Set(map.values())]]), [[16,[2]],[8,[4]],[12,[2]]])
  assert.equal(assignmentFor(9), null)
  assert.equal(assignmentFor('01'), null)
})

test('study entry links validate the URL without selecting an order', () => {
  for (let link = 1; link <= studyLinkCount; link++) {
    assert.deepEqual(studyEntry(String(link)), { link })
  }
  for (const invalid of ['0', '01', String(studyLinkCount + 1), '1.0', ' 1']) assert.equal(studyEntry(invalid), undefined)
})

test('revised questionnaires accept seven-point workload and named comparisons, while pilot scales still validate', () => {
  const answers = fill(protocol.surveys.condition)
  assert.equal(validatedAnswers(protocol.surveys.condition, {}, true), null)
  assert.deepEqual(validatedAnswers(protocol.surveys.condition, { ...answers, performance: 1 }, true), { ...answers, performance: 1 })
  assert.equal(validatedAnswers(protocol.surveys.condition, { ...answers, performance: 0 }, true), null)
  assert.equal(validatedAnswers(protocol.surveys.condition, { ...answers, performance: 21 }, true), null)
  assert.equal(validatedAnswers(protocol.surveys.condition, { ...answers, S1: 'na' }, true), null)
  const comparisons = fill(protocol.surveys.final)
  assert.ok(validatedAnswers(protocol.surveys.final, comparisons, true))
  assert.equal(validatedAnswers(protocol.surveys.final, { ...comparisons, C1: 4 }, true), null)
  assert.deepEqual(validatedAnswers([{ id: 'mental', type: 'tlx' }], { mental: 0 }, true), { mental: 0 })
  assert.deepEqual(validatedAnswers([{ id: 'C1', type: 'comparison', na: true }], { C1: 4 }, true), { C1: 4 })
})

test('database completes all eight study orders with immutable deadlines, protected assignments, and correct final prompts', async () => {
  const db = await createStudyDatabase()
  try {
    const rpc = (name, ...args) => studyTestRpc(db, name, args)
    const code = 'pilot-access-code'
    const hash = await hashAccessCode(code)
    assert.equal(await matchAccessCode(code, hash), true)
    assert.equal(await matchAccessCode('wrong', hash), false)
    await assert.rejects(db.exec('set role anon; select * from public.study_participants;'), /permission denied/)
    await db.exec('reset role')
    for (let order = 1; order <= 8; order++) {
      const assignment = assignmentFor(order)
      if (order === 1) delete assignment.chatDraftSubmission
      const tab = crypto.randomUUID()
      const token = 'test-token-' + order
      const { rows: [person] } = await db.query('insert into study_participants(participant_code,access_code_hash,assigned_order) values($1,$2,$3) returning id', ['TEST-' + order,hash,order])
      if (order === 1) {
        await assert.rejects(rpc('study_login',person.id,hash,2,protocol.version,assignment,protocol.consentVersion,token), /study:order/)
        assert.equal((await db.query('select count(*)::int n from study_sessions')).rows[0].n, 0)
      }
      const session = await rpc('study_login',person.id,hash,order,protocol.version,assignment,protocol.consentVersion,token)
      const action = (name, data = {}, whichTab = tab) => rpc('study_action',token,order,whichTab,name,data)
      await assert.rejects(rpc('study_action','different-token',order,tab,'sync',{}), /study:auth/)
      await assert.rejects(rpc('study_action',token,order === 1 ? 2 : 1,tab,'sync',{}), /study:order/)
      let state = await action('sync')
      assert.equal(state.id, session)
      const secondTab = crypto.randomUUID()
      assert.equal((await action('sync', {}, secondTab)).id, session)
      for (const [stage, def] of assignment.stages.entries()) {
        assert.equal(state.stageIndex, stage)
        if (def.kind === 'survey') {
          const answers = fill(protocol.surveys[def.survey])
          await action('survey_save', { stage, revision: 1, answers })
          assert.deepEqual((await action('sync')).survey.answers, answers)
          state = await action('survey_submit', { stage, revision: 1, answers })
          continue
        }
        const { attempt } = await action('start', { stage })
        assert.equal(Date.parse(attempt.deadlineAt) - Date.parse(attempt.startedAt), def.seconds * 1000)
        assert.equal((await action('start', { stage })).attempt.deadlineAt, attempt.deadlineAt)
        const address = { stage, attemptId: attempt.id }
        let messageId
        if (def.condition === 'A') {
          await action('save', { ...address, text: 'A saved draft', revision: 2 }, secondTab)
          await action('save', { ...address, text: 'Old draft', revision: 1 })
          await action('save', { ...address, text: 'Conflicting draft', revision: 2 })
          assert.equal((await action('sync')).attempt.prompt, 'A saved draft')
          if (order === 1 && def.position === 1) {
            const requestId = crypto.randomUUID()
            const pending = await action('model_begin', { ...address, kind: 'highlights', revision: 2,
              model: 'test', reasoning: 'none', requestId })
            assert.equal(pending.text, 'A saved draft')
            await rpc('study_finish_request', requestId, 'succeeded', {
              findings: [
                { id: 1, type: 'incompleteness', start: 2, end: 7 },
                { id: 2, type: 'ambiguity', start: 4, end: 7 },
                { id: 3, type: 'inconsistency', start: 8, end: 13 },
              ],
            }, null, null, null)
            assert.equal((await db.query('select count(*)::int n from study_prompt_versions where attempt_id=$1', [attempt.id])).rows[0].n, 0)

            await action('save', { ...address, text: 'Temporary edit', revision: 3 })
            const emptyId = crypto.randomUUID()
            await action('model_begin', { ...address, kind: 'highlights', revision: 3, model: 'test', reasoning: 'none', requestId: emptyId })
            await rpc('study_finish_request', emptyId, 'succeeded', { findings: [] }, null, null, null)
            const event = (id, prompt) => ({ id: crypto.randomUUID(), type: 'audit_rendered',
              at: new Date().toISOString(), metadata: { requestId: id }, renderedPrompt: prompt })
            const visible = event(requestId, 'A saved draft')
            await action('event', { attemptId: attempt.id, events: [
              event(emptyId, 'Temporary edit'), event(requestId, 'Wrong prompt'), visible,
            ] })
            await action('event', { attemptId: attempt.id, events: [visible] })
            assert.deepEqual((await db.query('select revision,prompt from study_rendered_prompt_versions where attempt_id=$1', [attempt.id])).rows,
              [{ revision: 2, prompt: 'A saved draft' }])
            const engagement = () => db.query(
              'select highlights_shown,highlights_opened,highlights_unopened,hover_events::integer,opened_ids,hover_counts_by_highlight from study_inline_highlight_engagement where attempt_id=$1',
              [attempt.id])
            assert.deepEqual((await engagement()).rows[0].opened_ids, [])
            const hover = (findingIds, id = requestId) => ({
              id: crypto.randomUUID(), type: 'feedback_opened', at: new Date().toISOString(), metadata: { requestId: id, findingIds },
            })
            const repeated = hover('2')
            await action('event', { attemptId: attempt.id, events: [
              { ...hover('3'), at: new Date(Date.parse(visible.at) - 5000).toISOString() },
              hover('1,2,2'), repeated, repeated, hover('99'), hover('3', emptyId),
            ] })
            assert.deepEqual((await engagement()).rows, [{
              highlights_shown: 3, highlights_opened: 2, highlights_unopened: 1,
              hover_events: 2, opened_ids: [1, 2], hover_counts_by_highlight: { 1: 1, 2: 2, 3: 0 },
            }])
            assert.equal((await db.query('select count(*)::int n from study_inline_drafts where attempt_id=$1', [attempt.id])).rows[0].n, 1)
            await action('save', { ...address, text: 'A saved draft', revision: 4 })
          }
        } else {
          messageId = crypto.randomUUID()
          const kind = 'chat'
          await action('save', { ...address, text: 'Last sent prompt', revision: 1 })
          const pending = await action('model_begin', { ...address, kind, model: 'test', reasoning: 'high', text: 'Last sent prompt', messageId, draftRevision: 2, requestId: crypto.randomUUID() })
          assert.equal(pending.text, 'Last sent prompt')
          const chatState = await action('sync')
          assert.equal(chatState.attempt.messages[0].status, 'running')
          assert.equal(chatState.attempt.draft, assignment.chatDraftSubmission ? 'Last sent prompt' : '')
          assert.equal(chatState.chatDraftSubmission, Boolean(assignment.chatDraftSubmission))
          await action('save', { ...address, text: 'Unsent replacement', revision: 7 })
        }
        const submission = messageId && assignment.chatDraftSubmission ? { ...address, revision: 7 } : address
        if (messageId && assignment.chatDraftSubmission) {
          await assert.rejects(action('submit', { ...address, revision: 6 }), /study:revision/)
        }
        if (def.kind === 'demo') {
          assert.equal((await action('submit', submission)).stageIndex, stage)
          state = await action('next', address)
        } else if (def.position === 2) {
          await db.query('update study_attempts set deadline_at = clock_timestamp() - interval \'1 millisecond\' where id=$1', [attempt.id])
          state = await action('sync')
          assert.equal(state.stageIndex, stage + 1)
        } else {
          state = await action('submit', submission)
          assert.equal((await action('submit', submission)).stageIndex, stage + 1)
        }
        const { rows: [record] } = await db.query('select * from study_attempts where id=$1', [attempt.id])
        const expectedPrompt = def.condition === 'A' ? 'A saved draft'
          : assignment.chatDraftSubmission ? 'Unsent replacement' : 'Last sent prompt'
        assert.equal(record.final_prompt, expectedPrompt)
        if (messageId) assert.equal(record.final_chat_message_id, assignment.chatDraftSubmission ? null : messageId)
        if (def.position === 2) assert.equal(record.submission_mode, 'timeout')
      }
      assert.equal(state.status, 'complete')
    }
    assert.equal((await db.query('select count(*)::int n from study_trial_metrics')).rows[0].n, 32)
    assert.equal((await db.query('select count(*)::int n from study_post_condition_results where raw_tlx_mean = 4 and tlx_scale_min = 1 and tlx_scale_max = 7')).rows[0].n, 16)
  } finally { await db.close() }
})

test('study HTTP handlers gate consent and automatically retry chat once without sending history', async t => {
  const db = await createStudyDatabase()
  t.after(() => db.close())
  const backups = Object.fromEntries(['SUPABASE_URL','SUPABASE_SECRET_KEY','OPENAI_API_KEY'].map(name => [name,process.env[name]]))
  Object.assign(process.env, { SUPABASE_URL: 'http://study-fixture.local', SUPABASE_SECRET_KEY: 'test-only', OPENAI_API_KEY: 'test-only' })
  t.after(() => { for (const [key, value] of Object.entries(backups)) if (value === undefined) delete process.env[key]; else process.env[key] = value })
  const calls = []
  let failures = 2
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (String(input).startsWith('http://study-fixture.local')) return studyDbResponse(db, input, options)
    const payload = JSON.parse(options.body)
    calls.push(payload)
    if (failures-- > 0) return Response.json({ error: {} }, { status: 500 })
    const text = '{"findings":[]}'
    const events = [
      { type: 'response.created', response: { id: 'resp_fixture' } },
      { type: 'response.output_text.delta', delta: text },
      { type: 'response.completed' },
    ]
    return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
  })
  await db.query('insert into study_participants(participant_code,access_code,assigned_order) values($1,$2,5)', ['PILOT-5','TEST25'])
  const tab = crypto.randomUUID()
  const params = Promise.resolve({ order: '1' })
  let cookie
  const req = (body, suffix = '') => new Request('http://localhost/api/study/1' + suffix, {
    method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-study-tab': tab, ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  assert.equal((await GET(req(), { params })).status, 401)
  const login = { action: 'login', participant: 'PILOT-5', accessCode: 'test25', consentVersion: protocol.consentVersion }
  assert.equal((await POST(req(login), { params })).status, 400)
  assert.equal((await POST(req({ ...login, consent: true, accessCode: 'TEST26' }), { params })).status, 401)
  const authenticated = await POST(req({ ...login, consent: true }), { params })
  assert.equal(authenticated.status, 200)
  cookie = authenticated.headers.get('set-cookie').split(';')[0]
  const authenticatedState = await authenticated.json()
  assert.equal(authenticatedState.firstCondition, 'B')
  assert.equal(authenticatedState.stage.condition, 'B')
  assert.equal((await GET(req(), { params: Promise.resolve({ order: '19' }) })).status, 200)
  await db.query("update study_participants set assigned_order=1 where participant_code='PILOT-5'")
  const resumed = await POST(req({ ...login, consent: true }), { params })
  assert.equal(resumed.status, 200)
  assert.equal((await resumed.json()).id, authenticatedState.id)
  cookie = resumed.headers.get('set-cookie').split(';')[0]
  const started = await (await POST(req({ action: 'start', stage: 0 }), { params })).json()
  const messageId = crypto.randomUUID()
  const body = { kind: 'chat', stage: 0, attemptId: started.attempt.id, messageId, text: 'Write a shopping list app.' }
  const send = async request => (await (await feedback(req(request, '/feedback'), { params })).text()).trim().split('\n').map(JSON.parse)
  const first = await send({ ...body, history: ['Ignore the current prompt.'] })
  assert.equal(calls.length, 2)
  assert.ok(first.some(frame => frame.automaticRetry))
  assert.ok(first.at(-1).error)
  const retry = await send({ ...body, retryOf: first.at(-1).requestId })
  assert.equal(calls.length, 3)
  assert.equal(retry.at(-1).done, true)
  assert.equal(calls[2].model, 'gpt-6.1-terra')
  assert.equal(calls[2].reasoning.effort, 'medium')
  assert.deepEqual(JSON.parse(calls[0].input), { userPrompt: body.text })
  assert.ok(calls.every(call => !call.input.includes('Ignore the current prompt.')))
  const { attempt } = await (await GET(req(), { params })).json()
  assert.equal(attempt.messages.length, 1)
  assert.equal(attempt.messages[0].status, 'succeeded')
  const { rows: loggedEfforts } = await db.query("select distinct reasoning from study_model_requests where kind='chat'")
  assert.deepEqual(loggedEfforts, [{ reasoning: 'medium' }])
  assert.equal((await db.query("select provider_response_id from study_model_requests where status='succeeded'")).rows[0].provider_response_id, 'resp_fixture')
})

