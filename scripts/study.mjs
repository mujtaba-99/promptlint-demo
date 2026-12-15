import { mkdir, writeFile } from 'node:fs/promises'
import { randomInt, randomUUID } from 'node:crypto'
import { resolve, join } from 'node:path'
import { studyDb } from '../src/lib/study/db.js'
import { newAccessCode, validParticipantCode } from '../src/lib/study/access.js'
import { studyEntry, studyOrder } from '../src/lib/study/protocol.js'

const [action, arg, extra] = process.argv.slice(2)
const usage = 'Commands: provision P01 1, seed-pilot, reset P01, revoke P01, export PATH'
const db = studyDb()

function result({ data, error }) {
  if (error) throw new Error(error.message)
  return data
}

async function provision(code, value) {
  const order = studyOrder(value)?.order
  if (!order || !validParticipantCode(code)) throw new Error('Provide a valid participant code and an order from 1 to 8.')
  const accessCode = newAccessCode()
  result(await db.from('study_participants').insert({ participant_code: code, access_code: accessCode, assigned_order: order }))
  const base = process.env.STUDY_BASE_URL || 'http://localhost:3000'
  const preferredLink = /^\d{1,2}$/.test(code) ? studyEntry(Number(code)) : undefined
  const link = preferredLink?.order === order ? preferredLink.link : order
  process.stdout.write(code + ' ' + new URL('/study/' + link, base) + ' ' + accessCode + '\n')
}

async function readAll(table, column, select = '*') {
  const rows = []
  const page = 500
  for (let offset = 0; ; offset += page) {
    const batch = result(await db.from(table).select(select).order(column).range(offset, offset + page - 1))
    rows.push(...batch)
    if (batch.length < page) return rows
  }
}

function csv(rows) {
  if (!rows.length) return ''
  const keys = Object.keys(rows[0])
  const cell = value => {
    const content = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
    return '"' + content.replaceAll('"','""') + '"'
  }
  return keys.map(cell).join(',') + '\n' + rows.map(row => keys.map(key => cell(row[key])).join(',')).join('\n') + '\n'
}

function shuffle(rows) {
  const shuffled = [...rows]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled
}

async function exportStudy(directory) {
  const raw = resolve(directory || join('data', 'study-export-' + new Date().toISOString().replaceAll(':', '-')))
  await mkdir(raw, { recursive: true, mode: 0o700 })
  const evaluator = join(raw, 'evaluator')
  await mkdir(evaluator, { recursive: true, mode: 0o700 })
  const researchTables = {
    study_sessions: 'id', study_consent_records: 'session_id', study_attempts: 'id',
    study_trial_metrics: 'attempt_id', study_rendered_prompt_versions: 'attempt_id',
    study_inline_highlight_engagement: 'request_id',
    study_chat_drafts: 'attempt_id', study_chat_messages: 'id', study_model_requests: 'id',
    study_surveys: 'session_id', study_post_condition_results: 'session_id',
    study_events: 'id', study_replay_links: 'session_id', study_incidents: 'id',
  }
  const tables = {}
  for (const [table, col] of Object.entries(researchTables)) {
    const columns = table === 'study_model_requests'
      ? 'id,attempt_id,retry_of,kind,model,reasoning,prompt_revision,chat_message_id,requested_at,first_response_at,finished_at,status,provider_response_id,response,error'
      : '*'
    const rows = await readAll(table, col, columns)
    tables[table] = rows
    await Promise.all([
      writeFile(join(raw, table + '.json'), JSON.stringify(rows, null, 2), { mode: 0o600 }),
      writeFile(join(raw, table + '.csv'), csv(rows), { mode: 0o600 }),
    ])
  }
  const sessions = new Map(tables.study_sessions.map(session => [session.id, session]))
  const mapping = []
  const blind = shuffle(tables.study_trial_metrics.filter(row => sessions.get(row.session_id)?.status === 'complete')).map(attempt => {
    const id = randomUUID()
    mapping.push({ submission_id: id, attempt_id: attempt.attempt_id })
    const session = sessions.get(attempt.session_id)
    const task = session.assignment.tasks?.[attempt.task_number]
    return { submission_id: id, task: task?.name, task_brief: task ? [task.scenario, task.goal, task.writingInstructions].join('\n\n') : null,
      task_version: session.protocol_version, final_prompt: attempt.final_prompt }
  })
  await Promise.all([
    writeFile(join(evaluator, 'submissions.json'), JSON.stringify(blind, null, 2), { mode: 0o600 }),
    writeFile(join(evaluator, 'submissions.csv'), csv(blind), { mode: 0o600 }),
    writeFile(join(raw, 'private-evaluator-mapping.json'), JSON.stringify(mapping, null, 2), { mode: 0o600 }),
  ])
  console.log('Research export written to ' + raw + '. Share only the evaluator folder for blind ratings.')
}

try {
  if (action === 'provision') await provision(arg?.toUpperCase(), extra)
  else if (action === 'seed-pilot') {
    if (process.env.STUDY_ALLOW_PILOT_SEED !== 'true') throw new Error('Set STUDY_ALLOW_PILOT_SEED=true on a separate pilot project.')
    for (let order = 1; order <= 8; order++) await provision('PILOT-' + order, order)
  } else if (action === 'reset' || action === 'revoke') {
    if (!validParticipantCode(arg?.toUpperCase())) throw new Error('Provide a participant code.')
    result(await db.rpc('study_end_session', { p_code: arg.toUpperCase(), p_operation: action }))
    console.log(action + ' complete for ' + arg.toUpperCase())
  } else if (action === 'export') await exportStudy(arg)
  else throw new Error(usage)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

