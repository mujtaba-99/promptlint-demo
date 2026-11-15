import { route, saveSubmission } from '../../../lib/api.js'
export const runtime = 'nodejs'
export const POST = route(saveSubmission)
