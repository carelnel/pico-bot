import { randomBytes, scryptSync } from 'node:crypto'

/** A stored portal password, in the shape server/utils/auth.ts keeps it. */
export function hashPasswordForTest(password: string, salt = Buffer.alloc(16, 7)): { salt: string; hash: string } {
  return { salt: salt.toString('hex'), hash: scryptSync(password, salt, 32).toString('hex') }
}

export const randomToken = () => randomBytes(8).toString('hex')
