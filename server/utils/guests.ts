// Guest links. With a portal password set, a link of its own lets somebody use the Remote page and
// nothing else: which requests that covers is spelled out here, and everything not on the list is
// refused. A guest who types to the robot is answered the way an audience is (server/utils/demo.ts).
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import type { GuestLink } from '../../shared/guests'
import { guestNever } from '../../shared/guests'
import type { RobotSummary } from '../../shared/protocol'
import { robotKeys } from '../../shared/robotSettings'
import type { RobotSection } from '../../shared/robotSettings'
import { defaultSettings } from '../../shared/settings'
import { kvGet, kvSet, now, useDb } from './db'
import type { publicSettings } from './settings'

/** The secret in the link is kept as it is, like the sign-ins beside it, so the link can be shown again. ("portal-": never in a backup.) */
type Stored = GuestLink & { token: string }
const KEY = 'portal-guests'
const COOKIE = 'picobot_guest'
// One cookie jar for http and https on the same machine: a name for each (see auth.ts).
const SECURE_COOKIE = 'picobot_guest_s'

const all = () => kvGet<Stored[]>(KEY, [])
const alive = (g: GuestLink) => !g.until || Date.parse(g.until) > Date.now()

export const listGuests = (): Stored[] => all()
export const forgetGuests = (): void => kvSet(KEY, null)

export function addGuest(input: Pick<GuestLink, 'name' | 'robots' | 'day' | 'own'> & { days: number }): Stored {
  const list = all()
  if (list.length >= 30) throw createError({ statusCode: 409, statusMessage: 'That is a lot of guests. Remove a link you no longer need first.' })
  const { days, ...rest } = input
  const guest: Stored = { ...rest, id: randomBytes(6).toString('hex'), token: randomBytes(24).toString('base64url'), until: days ? new Date(Date.now() + days * 86400_000).toISOString() : '', createdAt: now(), lastUsed: null }
  kvSet(KEY, [...list, guest])
  return guest
}

/** The link stops working at once, also in browsers that are using it. */
export function removeGuest(id: string): void {
  kvSet(KEY, all().filter((g) => g.id !== id))
}

const digest = (t: string) => createHash('sha256').update(t).digest()
function byToken(token: string | undefined): Stored | null {
  if (!token) return null
  return all().find((g) => alive(g) && timingSafeEqual(digest(g.token), digest(token))) ?? null
}

/** Opens the portal for the holder of a link, as far as the link goes. */
export function guestIn(event: H3Event, token: string): boolean {
  const guest = byToken(token)
  if (!guest) return false
  const secure = getRequestProtocol(event, { xForwardedProto: true }) === 'https'
  const maxAge = guest.until ? Math.max(60, Math.round((Date.parse(guest.until) - Date.now()) / 1000)) : 365 * 86400
  setCookie(event, secure ? SECURE_COOKIE : COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge, secure })
  return true
}
export function guestOut(event: H3Event): void {
  deleteCookie(event, COOKIE, { path: '/' })
  deleteCookie(event, SECURE_COOKIE, { path: '/', secure: true })
}

export function guestFrom(event: H3Event): GuestLink | null {
  const guest = byToken(getCookie(event, COOKIE)) ?? byToken(getCookie(event, SECURE_COOKIE))
  if (!guest) return null
  // Once an hour is enough to know whether a link is still in use.
  if (!guest.lastUsed || Date.now() - Date.parse(guest.lastUsed) > 3600_000) kvSet(KEY, all().map((g) => (g.id === guest.id ? { ...g, lastUsed: now() } : g)))
  const { token: _, ...rest } = guest
  return rest
}

export const mayUse = (guest: Pick<GuestLink, 'robots'>, robotId: string): boolean => !guest.robots.length || guest.robots.includes(robotId)

/** All that a guest's browser may ask for: what the Remote page needs. */
export function guestMay(guest: GuestLink, method: string, path: string): boolean {
  if (method === 'GET') return ['/api/robots', '/api/settings', '/api/today', '/api/weather'].includes(path)
  const m = method === 'POST' ? /^\/api\/robots\/([A-Za-z0-9_-]{1,64})\/(commands|tell|stop|listen|heard)$/.exec(path) : null
  return Boolean(m && mayUse(guest, m[1]!))
}

/** Set by the sign-in check for a request that comes from a guest. */
export const guestOf = (event: H3Event): GuestLink | null => (event.context.guest as GuestLink | undefined) ?? null

// --- what a guest gets to see -------------------------------------------------------------------------

export const robotsForGuest = (guest: GuestLink, robots: RobotSummary[]): Partial<RobotSummary>[] =>
  robots.filter((r) => mayUse(guest, r.id)).map((r) => {
    const { mode, expression, chest } = r.state
    const { matrix, servos, life } = r.capabilities
    return { id: r.id, name: r.name, status: r.status, online: r.online, virtual: r.virtual, state: { mode, expression, chest }, capabilities: { matrix, servos, life }, firmware: null, board: null, ip: null }
  })

/** What the picture of the robot on the Remote page is drawn from. Everything else is as on an empty server. */
const looks: RobotSection[] = ['face', 'chest', 'clock', 'motion']
export function settingsForGuest(guest: GuestLink, full: ReturnType<typeof publicSettings>): Partial<typeof full> {
  const only = (section: RobotSection, from: Record<string, unknown> | undefined) => Object.fromEntries(robotKeys[section].filter((k) => from && k in from).map((k) => [k, from![k]]))
  const out = structuredClone(defaultSettings) as unknown as Record<string, unknown>
  for (const section of looks) out[section] = { ...defaultSettings[section], ...only(section, full[section] as Record<string, unknown>) }
  Object.assign(out.chest as object, { custom: full.chest.custom })
  Object.assign(out.clock as object, { timeZone: full.clock.timeZone })
  const robots = Object.fromEntries(Object.entries(full.robots).filter(([id]) => mayUse(guest, id)).map(([id, own]) => [id, {
    ...Object.fromEntries(looks.filter((s) => own[s]).map((s) => [s, only(s, own[s] as Record<string, unknown>)])),
    ai: { robotName: own.ai?.robotName ?? full.ai.robotName },
  }]))
  return { ...out, secretsSet: {}, serverTimeZone: full.serverTimeZone, robots } as Partial<typeof full>
}

// --- a guest talking to the robot ---------------------------------------------------------------------

const asking = new AsyncLocalStorage<GuestLink>()
/** Everything done while this runs knows that a guest asked for it. */
export const asGuest = <T>(guest: GuestLink, run: () => T): T => asking.run(guest, run)
export const guestAsking = (): GuestLink | null => asking.getStore() ?? null
/** Whether what is being asked now may reach this robot: always, unless a guest asks whose link is for others. */
export const mayUseNow = (robotId: string): boolean => mayUse(guestAsking() ?? { robots: [] }, robotId)
export const guestMayNot = (command: string): boolean => Boolean(guestAsking() && guestNever.includes(command))

const talkKey = (robotId: string) => `guest-talk:${robotId}`
/** What a guest said stays out of the diary, and is how the AI tells their chat from the owner's. */
export function noteGuestTalk(robotId: string, conversation: number): void {
  if (guestAsking()) kvSet(talkKey(robotId), [conversation, ...kvGet<number[]>(talkKey(robotId), [])].slice(0, 100))
}
export const isGuestTalk = (robotId: string, conversation: number): boolean => kvGet<number[]>(talkKey(robotId), []).includes(conversation)

/** The moment after the last thing the owner said to it: a guest's chat begins there, with none of what came before. */
export function guestSince(robotId: string): string {
  const rows = useDb().prepare('SELECT id, created_at FROM conversations WHERE robot_id = ? ORDER BY id DESC LIMIT 100').all(robotId) as { id: number; created_at: string }[]
  const theirs = new Set(kvGet<number[]>(talkKey(robotId), []))
  const last = rows.find((r) => !theirs.has(r.id))
  return last ? new Date(Date.parse(last.created_at) + 1).toISOString() : new Date(0).toISOString()
}
