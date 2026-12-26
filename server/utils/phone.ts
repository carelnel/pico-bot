// Reminders and the like on your phone, for when you are not in the room with a robot. Two ways
// there: straight to a browser that has the portal open over https (Web Push), or through the ntfy
// app, which needs nothing but a topic. Which kinds go, and whether only when you are out, is in
// the "phone" settings; the phones themselves are kept apart, and stay out of backups.
import { randomBytes } from 'node:crypto'
import type { AlertKind } from '../../shared/settings'
import { alertKinds } from '../../shared/settings'
import { kvGet, kvSet, now } from './db'
import { listRobots } from './robots'
import type { PushKeys, PushTarget } from './webpush'
import { knownPushService, makePushKeys, sendPush } from './webpush'

/** Something to do about it from the notification: `url` is one of this server's own addresses, which gets an empty POST. */
export interface PhoneAction { title: string; url: string }
export interface PhoneNote {
  kind: AlertKind
  /** One event is told once, however many robots say it. */
  key: string
  title: string
  body: string
  actions?: PhoneAction[]
}

interface Device extends PushTarget { id: string; name: string; addedAt: string; lastAt: string | null; problem: string | null }
interface Ntfy { on: boolean; server: string; topic: string; token: string; /** How the phone reaches this portal, for the buttons. */ address: string; lastAt: string | null; problem: string | null }

const MAX_DEVICES = 20
const devices = () => kvGet<Device[]>('phone-devices', [])
export const NTFY_SERVER = 'https://ntfy.sh'
const ntfy = (): Ntfy => ({ on: false, server: NTFY_SERVER, topic: '', token: '', address: '', lastAt: null, problem: null, ...kvGet<Partial<Ntfy>>('phone-ntfy', {}) })
// The topic is the only thing between the messages and anybody else, so nobody gets to guess it.
const newTopic = () => `pico-${randomBytes(15).toString('base64url').replace(/[-_]/g, 'x')}`

function pushKeys(): PushKeys {
  let keys = kvGet<PushKeys | null>('phone-keys', null)
  if (!keys) {
    keys = makePushKeys()
    kvSet('phone-keys', keys)
  }
  return keys
}

/** Whether a presence sensor sees someone. Null when no robot that is on has one. */
export function someoneHome(): boolean | null {
  const seen = listRobots('paired').filter((r) => !r.virtual && r.online && typeof r.state.present === 'boolean')
  return seen.length ? seen.some((r) => r.state.present) : null
}

export function phoneInfo() {
  const n = ntfy()
  return {
    publicKey: pushKeys().publicKey,
    home: someoneHome(),
    devices: devices().map(({ id, name, addedAt, lastAt, problem, endpoint }) => ({ id, name, addedAt, lastAt, problem, endpoint })),
    ntfy: { on: n.on, server: n.server, topic: n.topic, hasToken: Boolean(n.token), address: n.address, lastAt: n.lastAt, problem: n.problem },
  }
}

export function addDevice(target: PushTarget, name: string): string {
  if (!knownPushService(target.endpoint)) throw createError({ statusCode: 400, statusMessage: 'This browser has its notifications delivered by a service Pico-Bot doesn\'t know. Use the ntfy app instead.' })
  if (Buffer.from(target.keys.p256dh, 'base64url').length !== 65 || Buffer.from(target.keys.auth, 'base64url').length !== 16) throw createError({ statusCode: 400, statusMessage: 'That is not a browser\'s notification address.' })
  const others = devices().filter((d) => d.endpoint !== target.endpoint)
  if (others.length >= MAX_DEVICES) throw createError({ statusCode: 409, statusMessage: 'That is a lot of phones. Remove one first.' })
  const id = randomBytes(8).toString('hex')
  kvSet('phone-devices', [...others, { id, name, endpoint: target.endpoint, keys: { p256dh: target.keys.p256dh, auth: target.keys.auth }, addedAt: now(), lastAt: null, problem: null }])
  return id
}
export function removeDevice(id: string): boolean {
  const all = devices()
  kvSet('phone-devices', all.filter((d) => d.id !== id))
  return all.some((d) => d.id === id)
}

export function setNtfy(change: { on?: boolean; server?: string; token?: string; address?: string; newTopic?: boolean }): void {
  const n = ntfy()
  const server = change.server === undefined ? n.server : change.server.trim().replace(/\/+$/, '') || NTFY_SERVER
  for (const url of [server, change.address]) if (url && !/^https?:\/\/[^\s/@]+(\/[^\s]*)?$/i.test(url)) throw createError({ statusCode: 400, statusMessage: 'An address starts with http:// or https://.' })
  kvSet('phone-ntfy', {
    ...n,
    on: change.on ?? n.on,
    server,
    // A key for one server is not sent to another.
    token: change.token !== undefined ? change.token.trim() : server === n.server ? n.token : '',
    address: change.address === undefined ? n.address : change.address.trim().replace(/\/+$/, ''),
    topic: !n.topic || change.newTopic ? newTopic() : n.topic,
    problem: null,
  })
}

// --- buttons on a notification ----------------------------------------------------------------------
// A phone that is out isn't signed in to the portal, so each button carries a ticket of its own: it
// does that one thing, once, within a day.

interface Ticket { url: string; until: number }
/** Lets this server call itself for a ticket, past the portal's password. Known to nobody else, new at every start. */
export const insideKey = randomBytes(24).toString('hex')
const ownAddress = (url: string) => /^\/api\/(?!device\/|auth|phone\/)[\w/-]+$/.test(url)

function ticketFor(url: string): string {
  const all = Object.entries(kvGet<Record<string, Ticket>>('phone-tickets', {})).filter(([, t]) => t.until > Date.now()).slice(-200)
  const id = randomBytes(18).toString('base64url')
  kvSet('phone-tickets', Object.fromEntries([...all, [id, { url, until: Date.now() + 24 * 3600_000 }]]))
  return id
}
/** What a ticket is for. It is used up by asking. */
export function useTicket(id: string): string | null {
  const all = kvGet<Record<string, Ticket>>('phone-tickets', {})
  const t = Object.hasOwn(all, id) ? all[id] : undefined
  if (!t) return null
  kvSet('phone-tickets', Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)))
  return t.until > Date.now() ? t.url : null
}

// --- sending ----------------------------------------------------------------------------------------

const urgentKinds: readonly AlertKind[] = ['timer', 'alarm', 'reminder', 'calendar']

async function toDevice(d: Device, note: PhoneNote, buttons: { title: string; url: string }[]): Promise<string> {
  const result = await sendPush(d, { title: note.title.slice(0, 120), body: note.body.slice(0, 600), tag: note.key.slice(0, 100), open: '/today', actions: buttons.slice(0, 2) }, pushKeys(), urgentKinds.includes(note.kind))
  // (Read again: another phone may have been added or removed in the meantime.)
  if (result === 'gone') removeDevice(d.id)
  else kvSet('phone-devices', devices().map((x) => (x.id === d.id ? { ...x, lastAt: result === 'ok' ? now() : x.lastAt, problem: result === 'ok' ? null : result } : x)))
  return result
}

async function toNtfy(note: PhoneNote, buttons: { title: string; url: string }[]): Promise<string> {
  const n = ntfy()
  let result = 'ok'
  try {
    const r = await fetch(n.server, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(n.token ? { authorization: `Bearer ${n.token}` } : {}) },
      body: JSON.stringify({
        topic: n.topic,
        title: note.title.slice(0, 120),
        message: note.body.slice(0, 1000) || note.title.slice(0, 120),
        priority: urgentKinds.includes(note.kind) ? 4 : 3,
        ...(n.address ? { click: `${n.address}/today`, actions: buttons.slice(0, 3).map((b) => ({ action: 'http', label: b.title, url: `${n.address}${b.url}`, method: 'POST', clear: true })) } : {}),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    if (!r.ok) result = r.status === 401 || r.status === 403 ? 'the ntfy server wants an access token' : r.status === 429 ? 'too many messages for today, says the ntfy server' : `the ntfy server answered ${r.status}`
  } catch {
    result = 'the ntfy server didn\'t answer'
  }
  const after = ntfy()
  kvSet('phone-ntfy', { ...after, lastAt: result === 'ok' ? now() : after.lastAt, problem: result === 'ok' ? null : result })
  return result
}

/** Sends to every phone (or the one named), whatever the settings say. What went wrong, per phone. */
export async function sendToPhones(note: PhoneNote, only?: string): Promise<string[]> {
  const buttons = (note.actions ?? []).filter((a) => ownAddress(a.url))
  // Each phone has tickets of its own: used on one, the button still works on the other.
  const tickets = () => buttons.map((a) => ({ title: a.title, url: `/api/phone/do/${ticketFor(a.url)}` }))
  const jobs = devices().filter((d) => !only || d.id === only).map((d) => toDevice(d, note, tickets()))
  if (ntfy().on && (!only || only === 'ntfy')) jobs.push(toNtfy(note, tickets()))
  return Promise.all(jobs)
}

const told = new Map<string, number>()
const SAME_EVENT_MS = 3 * 60_000

/** Whether this event should go to a phone now. Asking counts: the second robot with the same news gets a no. */
function wanted(note: PhoneNote): boolean {
  const { phone } = getSettings()
  if (!phone.kinds.includes(note.kind)) return false
  if (phone.when === 'out' && someoneHome()) return false
  if (!devices().length && !ntfy().on) return false
  for (const [key, at] of told) if (Date.now() - at > SAME_EVENT_MS) told.delete(key)
  if (told.has(note.key)) return false
  told.set(note.key, Date.now())
  return true
}

/** Something happened: on your phone too, when that is what you asked for. Never holds anything up. */
export function tellPhone(note: PhoneNote): boolean {
  if (!wanted(note)) return false
  void sendToPhones(note).catch((error) => console.error('[phone]', error))
  return true
}

export const kindLabel = (kind: AlertKind): string => ({ reminder: 'Reminder', alarm: 'Alarm', timer: 'Timer', calendar: 'Coming up', message: 'Message', weather: 'Weather', briefing: 'Good morning' } as Partial<Record<AlertKind, string>>)[kind] ?? alertKinds.find((k) => k.key === kind)?.label ?? 'Your robot'
