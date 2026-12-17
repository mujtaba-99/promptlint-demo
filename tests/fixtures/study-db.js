import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

export async function createStudyDatabase() {
  const db = new PGlite()
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
  for (const name of ['202612140001_study.sql', '202612140002_research_views.sql', '202612140003_direct_access_codes.sql',
    '202612140004_restore_access_code_compatibility.sql', '202612140005_archive_inline_rendered_prompts.sql',
    '202612150001_inline_highlight_engagement.sql', '202612150002_workload_scale_versions.sql',
    '202612150003_allow_multiple_study_tabs.sql',
    '202612160001_persistent_chat_drafts.sql',
    '202612170001_load_study_order_from_session.sql']) {
    await db.exec(await readFile(new URL('../../supabase/migrations/' + name, import.meta.url), 'utf8'))
  }
  return db
}

const functions = {
  study_check_login_limit: ['text','integer'],
  study_login: ['uuid','text','integer','text','jsonb','text','text'],
  study_action: ['text','integer','uuid','text','jsonb'],
  study_session_action: ['text','uuid','text','jsonb'],
  study_finish_request: ['uuid','text','jsonb','text','timestamptz','text'],
  study_end_session: ['text','text'],
}

export async function studyTestRpc(db, name, args) {
  const types = functions[name]
  if (!types) throw new Error('Unsupported test RPC')
  const parameters = args.map((value, index) => value == null ? null : types[index] === 'jsonb' ? JSON.stringify(value) : value)
  const result = await db.query('select public.' + name + '(' + types.map((type, i) => '$' + (i + 1) + '::' + type).join(',') + ') value', parameters)
  return result.rows[0].value
}

export async function studyDbResponse(db, input, options) {
  const url = new URL(input)
  const type = url.pathname.split('/').at(-1)
  try {
    if (url.pathname.includes('/rpc/')) return Response.json(await studyTestRpc(db, type, Object.values(JSON.parse(options.body))))
    if (type === 'study_participants') {
      const code = url.searchParams.get('participant_code')?.slice(3)
      const result = await db.query('select id,access_code,access_code_hash,status,assigned_order from study_participants where participant_code=$1', [code])
      return Response.json(result.rows)
    }
    if (type === 'study_sessions') {
      const id = url.searchParams.get('participant_id')?.slice(3)
      const result = await db.query(
        "select assignment->>'order' as assigned_order from study_sessions where participant_id=$1 and status<>'abandoned' order by started_at desc limit 1",
        [id],
      )
      return Response.json(result.rows)
    }
    return Response.json({ message: 'Unknown test route' }, { status: 404 })
  } catch (error) {
    return Response.json({ message: error.message, code: error.code }, { status: 400 })
  }
}

