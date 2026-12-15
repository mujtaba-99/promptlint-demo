import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
export const tokenHash = token => createHash('sha256').update(token).digest('hex')
export const newToken = () => randomBytes(32).toString('base64url')
export const newAccessCode = () => randomBytes(18).toString('base64url')
export const validParticipantCode = code => typeof code === 'string' && /^[A-Z0-9][A-Z0-9-]{1,39}$/.test(code)
export const validUuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)

export async function hashAccessCode(code, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + (await derive(code, salt, 64)).toString('hex')
}

export async function matchAccessCode(code, saved) {
  const fallback = '0'.repeat(32) + ':' + '0'.repeat(128)
  const expected = /^[0-9a-f]{32}:[0-9a-f]{128}$/.test(saved || '') ? saved : fallback
  const actual = await hashAccessCode(code, expected.split(':')[0])
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected)) && expected !== fallback
}

