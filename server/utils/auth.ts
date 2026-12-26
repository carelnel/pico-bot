// An optional password for the portal. Off by default (it is a home-network tool); with one set,
// every page asks for it once per browser. Robots are never asked: they have their own secrets.

import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { kvGet, kvSet } from './db'
import { forgetGuests, guestOut } from './guests'

interface Stored { salt: string; hash: string }
const COOKIE = 'picobot'
// The portal can be open at two addresses on one machine: plain http, and https (the secure address
// for the virtual robot's microphone, or a reverse proxy). Browsers keep one cookie jar for both,
// and will not let a plain page replace a cookie that was set as "secure". With one name for both,
// signing in at the https address made it impossible to sign in at the plain one for 90 days. So
// each has its own.
const SECURE_COOKIE = 'picobot_s'
const isSecure = (event: H3Event) => getRequestProtocol(event, { xForwardedProto: true }) === 'https'
const sessions = () => kvGet<Record<string, number>>('portal-sessions', {})

export const passwordSet = () => Boolean(kvGet<Stored | null>('portal-password', null))

export function passwordRight(password: string): boolean {
  const stored = kvGet<Stored | null>('portal-password', null)
  if (!stored) return true
  const hash = scryptSync(password, Buffer.from(stored.salt, 'hex'), 32)
  const want = Buffer.from(stored.hash, 'hex')
  return hash.length === want.length && timingSafeEqual(hash, want)
}

/** Sets, changes or (with an empty one) removes the password. Everyone else is signed out. */
export function setPassword(password: string): void {
  if (!password) {
    kvSet('portal-password', null)
    kvSet('portal-sessions', null)
    // Without a password nothing is closed, and old links should not come back to life with the next one.
    forgetGuests()
    return
  }
  const salt = randomBytes(16)
  kvSet('portal-password', { salt: salt.toString('hex'), hash: scryptSync(password, salt, 32).toString('hex') })
  kvSet('portal-sessions', null)
}

export function signIn(event: H3Event): void {
  const token = randomBytes(24).toString('hex')
  // Sessions that ran out are dropped along the way.
  const all = Object.fromEntries(Object.entries(sessions()).filter(([, until]) => until > Date.now()))
  all[token] = Date.now() + 90 * 86400_000
  kvSet('portal-sessions', all)
  // Reached over https (a reverse proxy in front): the browser then never sends the cookie over plain http.
  const secure = isSecure(event)
  setCookie(event, secure ? SECURE_COOKIE : COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 90 * 86400, secure })
}

export function signOut(event: H3Event): void {
  guestOut(event)
  const tokens = [getCookie(event, COOKIE), getCookie(event, SECURE_COOKIE)].filter(Boolean)
  if (tokens.length) kvSet('portal-sessions', Object.fromEntries(Object.entries(sessions()).filter(([t]) => !tokens.includes(t))))
  deleteCookie(event, COOKIE, { path: '/' })
  if (isSecure(event)) deleteCookie(event, SECURE_COOKIE, { path: '/', secure: true })
}

export function signedIn(event: H3Event): boolean {
  if (!passwordSet()) return true
  const all = sessions()
  // (A sign-in from before the two names existed carries the first name over https too.)
  return [getCookie(event, COOKIE), getCookie(event, SECURE_COOKIE)].some((token) => Boolean(token && (all[token] ?? 0) > Date.now()))
}

/** Compares two secrets without the time it takes giving away how much of a guess was right. */
export function sameText(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest()
  const y = createHash('sha256').update(b).digest()
  return timingSafeEqual(x, y)
}

/** The key other systems put on /api/notify when a password is set (made the first time it is asked for). */
export function notifyKey(): string {
  let key = kvGet<string>('portal-notify-key', '')
  if (!key) {
    key = randomBytes(12).toString('hex')
    kvSet('portal-notify-key', key)
  }
  return key
}

// A few wrong guesses and the door stays shut for a while.
const tries = new Map<string, { n: number; until: number }>()
export function tooManyTries(who: string): boolean {
  const t = tries.get(who)
  return Boolean(t && t.n >= 8 && t.until > Date.now())
}
export function wrongTry(who: string): void {
  // Old entries go, so the list can't grow without end.
  if (tries.size > 500) for (const [k, v] of tries) if (v.until < Date.now()) tries.delete(k)
  const t = tries.get(who)
  if (!t || t.until < Date.now()) tries.set(who, { n: 1, until: Date.now() + 10 * 60_000 })
  else t.n++
}
export const rightTry = (who: string) => tries.delete(who)
