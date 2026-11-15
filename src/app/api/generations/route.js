import { readdir, readFile } from 'node:fs/promises'
import { dataPath, getSubmission, route } from '../../../lib/api.js'
export const runtime = 'nodejs'
export const POST = route(async b => {
  await getSubmission(b.submissionId)
  let names
  try { names = await readdir(dataPath('generations')) } catch (error) { if (error.code === 'ENOENT') return []; throw error }
  const records = await Promise.all(names.filter(n => /^[a-f0-9-]+\.json$/.test(n)).map(async name => JSON.parse(await readFile(dataPath('generations', name), 'utf8'))))
  return records.filter(r => r.submissionId === b.submissionId).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
})
