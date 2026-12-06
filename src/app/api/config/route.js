import { loadStudy, publicTask } from '../../../lib/core.js'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export function GET() {
  const { data, tasks } = loadStudy()
  return Response.json({ configured: Boolean(process.env.OPENAI_API_KEY), model: process.env.OPENAI_MODEL || 'gpt-4.1-mini', tasks: tasks.map(publicTask), assignments: data.study.assignment.rows, baseline: data.study.conditions.baseline }, { headers: { 'Cache-Control': 'no-store' } })
}
