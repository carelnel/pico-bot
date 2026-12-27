// Home Assistant: fetching what is in the house, keeping a copy of the names, types and rooms so
// that a sentence can be understood at once, and switching things. How a sentence is understood is
// in shared/home.ts.
//
// The copy holds names, not whether something is on: that is asked for at the moment it matters.
import type { Home, HomeAsk, HomeDevice, HomeDoing, KnownHome, RawEntity, RawHome, RawState } from '../../shared/home'
import { buildHome, mayUseDevice, theDevice } from '../../shared/home'
import type { HomeStates } from '../../shared/homeWords'
import { answerWords, doneWords, goneWords, isGone, reading, stateOf } from '../../shared/homeWords'
import { kvGet, kvSet, useDb } from './db'
import { problem } from './diagnostics'
import { guestAsking } from './guests'
import { roomsInUse } from './rooms'
import { getSettings, updateSection } from './settings'

/** Something that can be said out loud, and shown on the page. */
export class HomeError extends Error {
  constructor(public why: 'address' | 'away' | 'token' | 'refused' | 'slow', message: string) {
    super(message)
  }
}

const COPY = 'home-copy'
/** The copy is renewed this often; a new lamp is also looked for when somebody names one that isn't in it. */
const REFRESH_MS = 10 * 60_000
const LOOK_AGAIN_MS = 20_000
const CONNECT_MS = 10_000
/** A blind or a slow Zigbee lamp takes its time; the robot is standing there with its mouth open. */
const CALL_MS = 8000
const MAX_DEVICES = 2000

export interface HomeCopy extends Home { url: string; version: string; name: string; at: string }

// --- the address -------------------------------------------------------------------------------------

/** "homeassistant.local:8123/lovelace" as the address to talk to. Null when it is none. */
export function homeAddress(typed: string): string | null {
  const t = typed.trim()
  if (!t || t.length > 300) return null
  const full = /^[a-z]+:\/\//i.test(t) ? t : `http://${t}`
  if (!URL.canParse(full)) return null
  const u = new URL(full)
  if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password) return null
  // Home Assistant listens on 8123 unless something sits in front of it, and that something speaks https.
  if (u.protocol === 'http:' && !u.port && !/^http:\/\/[^/]+:80(?:\/|$)/i.test(full)) u.port = '8123'
  return u.origin
}

const unreachable = (url: string) => new HomeError('away', /\.local(?::|$)/.test(url)
  ? 'Home Assistant didn\'t answer there. A server often can\'t find names that end in .local: use its number instead, such as http://192.168.1.50:8123. In Home Assistant it is under Settings, System, Network.'
  : 'Home Assistant didn\'t answer at that address. Is it switched on, and is the address right?')
const badToken = () => new HomeError('token', 'Home Assistant doesn\'t accept that token. Make a new one in your profile there and paste all of it.')

// --- fetching ----------------------------------------------------------------------------------------

/** Everything about the house in one go, over the connection Home Assistant's own pages use: only that one knows the rooms. */
export async function fetchHome(url: string, token: string): Promise<HomeCopy> {
  let socket: WebSocket
  try {
    socket = new WebSocket(`${url.replace(/^http/, 'ws')}/api/websocket`)
  } catch {
    throw unreachable(url)
  }
  const waiting = new Map<number, { good: (v: unknown) => void; bad: (e: Error) => void }>()
  let last = 0
  let version = ''
  let end: (e: Error) => void = () => {}
  const broken = new Promise<never>((_, reject) => { end = reject })
  broken.catch(() => {})
  const timer = setTimeout(() => end(unreachable(url)), CONNECT_MS)
  const ready = new Promise<void>((resolve) => {
    socket.addEventListener('message', (event) => {
      let m: { type?: string; id?: number; ha_version?: string; success?: boolean; result?: unknown; error?: { message?: string } }
      try {
        m = JSON.parse(String(event.data))
      } catch {
        return
      }
      if (m.type === 'auth_required') socket.send(JSON.stringify({ type: 'auth', access_token: token }))
      else if (m.type === 'auth_invalid') end(badToken())
      else if (m.type === 'auth_ok') {
        version = String(m.ha_version ?? '')
        resolve()
      } else if (m.type === 'result') {
        const w = waiting.get(m.id!)
        waiting.delete(m.id!)
        if (m.success) w?.good(m.result)
        else w?.bad(new Error(m.error?.message ?? 'refused'))
      }
    })
    socket.addEventListener('error', () => end(unreachable(url)))
    socket.addEventListener('close', () => end(unreachable(url)))
  })
  const ask = <T>(type: string, more: Record<string, unknown> = {}): Promise<T> => Promise.race([broken, new Promise<T>((good, bad) => {
    const id = ++last
    waiting.set(id, { good: good as (v: unknown) => void, bad })
    socket.send(JSON.stringify({ id, type, ...more }))
  })])
  try {
    await Promise.race([broken, ready])
    const [states, entities, devices, areas, floors, config] = await Promise.all([
      ask<RawState[]>('get_states'),
      ask<RawEntity[]>('config/entity_registry/list'),
      ask<RawHome['devices']>('config/device_registry/list'),
      ask<RawHome['areas']>('config/area_registry/list'),
      // (Floors came later than the rest; without them there simply are none.)
      ask<RawHome['floors']>('config/floor_registry/list').catch(() => []),
      ask<{ location_name?: string }>('get_config').catch(() => ({ location_name: '' })),
    ])
    // Other names for a device are only told when asked for by id.
    const home = buildHome({ states, entities, devices, areas, floors })
    const listed = new Set(entities.map((e) => e.entity_id))
    const ids = home.devices.map((d) => d.id).filter((id) => listed.has(id)).slice(0, MAX_DEVICES)
    const more = ids.length ? await ask<Record<string, { aliases?: (string | null)[] } | null>>('config/entity_registry/get_entries', { entity_ids: ids }).catch(() => ({} as Record<string, null>)) : {}
    for (const d of home.devices) d.aliases = (more[d.id]?.aliases ?? []).filter((a): a is string => typeof a === 'string' && Boolean(a.trim())).map((a) => a.slice(0, 80))
    return { ...home, devices: home.devices.slice(0, MAX_DEVICES), url, version, name: String(config.location_name ?? '').slice(0, 80), at: new Date().toISOString() }
  } catch (error) {
    if (error instanceof HomeError) throw error
    throw new HomeError('refused', `Home Assistant answered, but wouldn't list its devices (${error instanceof Error ? error.message.slice(0, 120) : 'no reason given'}).`)
  } finally {
    clearTimeout(timer)
    socket.close()
  }
}

// --- the copy ----------------------------------------------------------------------------------------

let copy: HomeCopy | null | undefined
let from: unknown
/** What is known of the house, or null when nothing is connected. */
export function homeCopy(): HomeCopy | null {
  const { url, token } = getSettings().home
  if (!url || !token) return null
  // (Another database, in the tests or after a backup was put back, has another copy.)
  if (copy === undefined || from !== useDb()) {
    copy = kvGet<HomeCopy | null>(COPY, null)
    from = useDb()
  }
  return copy?.url === url ? copy : null
}
function keep(next: HomeCopy | null): void {
  copy = next
  from = useDb()
  kvSet(COPY, next)
}

let trouble: { message: string; since: string } | null = null
export const homeTrouble = () => trouble
let busy: Promise<HomeCopy | null> | null = null
let lastTry = 0

/** Fetches the copy again. When that fails, the old one stays: the names in it are still right. */
export function refreshHome(): Promise<HomeCopy | null> {
  const { url, token } = getSettings().home
  if (!url || !token) return Promise.resolve(null)
  busy ??= (async () => {
    lastTry = Date.now()
    try {
      const next = await fetchHome(url, token)
      // Disconnected, or connected to another house, in the meantime.
      const now = getSettings().home
      if (now.url === url && now.token === token) {
        keep(next)
        trouble = null
      }
      return homeCopy()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'It failed.'
      if (trouble?.message !== message) {
        problem('home assistant', error)
        trouble = { message, since: new Date().toISOString() }
      }
      throw error
    } finally {
      busy = null
    }
  })()
  return busy
}

/** Every now and then, from the server's clock. */
export function tickHome(): void {
  const { url, token } = getSettings().home
  if (!url || !token || Date.now() - lastTry < (trouble ? 2 : 1) * REFRESH_MS / (homeCopy() ? 1 : 5)) return
  void refreshHome().catch(() => null)
}

/** Somebody named something that isn't in the copy: it may be new. True when it is worth understanding the sentence again. */
export async function lookAgain(): Promise<boolean> {
  const had = homeCopy()
  if (!had || Date.now() - Math.max(lastTry, Date.parse(had.at)) < LOOK_AGAIN_MS) return false
  const now = await Promise.race([refreshHome().catch(() => null), new Promise<null>((r) => setTimeout(r, 4000, null))])
  return Boolean(now && now.at !== had.at)
}

/** Connects: tries the address and the token first, and saves nothing that doesn't work. */
export async function connectHome(typed: string, token: string): Promise<HomeCopy> {
  const url = homeAddress(typed)
  if (!url) throw new HomeError('address', 'Type the address you open Home Assistant at, such as http://192.168.1.50:8123.')
  const saved = getSettings().home
  // The saved token is only for the house it was given for.
  const use = token.trim() || (saved.url === url ? saved.token : '')
  if (!use) throw new HomeError('token', 'Paste the access token first.')
  const found = await fetchHome(url, use)
  updateSection('home', { url, token: use })
  lastTry = Date.now()
  trouble = null
  keep(found)
  return found
}

export function disconnectHome(): void {
  updateSection('home', { url: '', token: null })
  trouble = null
  keep(null)
}

/** The house as this robot knows it, for understanding what it hears. */
export function homeFor(robotId: string | null, room: string | null = null): KnownHome | undefined {
  const known = homeCopy()
  if (!known) return undefined
  const { devices } = getSettings().home
  // A guest never gets at the locks, whatever the owner's robots may do.
  const guest = Boolean(guestAsking())
  return { devices: known.devices, areas: known.areas, floors: known.floors, room: robotId ? room : null, robotRooms: roomsInUse(), may: (d) => mayUseDevice(d, devices) && !(guest && d.careful) }
}

/** What the AI needs to know to ask for something by its right name. Empty when it isn't told. */
export function homeForPrompt(): string {
  const known = homeCopy()
  const { devices, ai } = getSettings().home
  if (!known || !ai) return ''
  const usable = known.devices.filter((d) => !d.asked && !d.careful && mayUseDevice(d, devices)).slice(0, 120)
  if (!usable.length) return ''
  const rooms = new Map<string, string[]>()
  for (const d of usable) {
    const at = known.areas.find((a) => a.id === d.area)?.name ?? 'No room'
    rooms.set(at, [...(rooms.get(at) ?? []), d.name])
  }
  return [
    '# The house',
    'You can switch things in the house with a "do" action: "turn on the kitchen lights", "dim the reading light to 30 percent", "close the blinds", "set the bedroom heating to 21", "is the TV on". Use it when that is clearly what they want, also when they say it in a roundabout way ("it\'s too dark in the kitchen"). Name the thing or the room exactly as below. You can\'t switch something for a while or at a later time. Never say that something is on, off or done yourself: the skill looks and says so. Locks, garage doors, gates and alarms are not yours to work: people have to ask for those in plain words themselves.',
    ...[...rooms].map(([room, list]) => `- ${room}: ${list.join(', ')}`),
  ].join('\n')
}

// --- doing it ----------------------------------------------------------------------------------------

async function call(path: string, init: { method?: string; body?: unknown } = {}): Promise<unknown> {
  const { url, token } = getSettings().home
  let response: Response
  try {
    response = await fetch(`${url}/api/${path}`, {
      method: init.method ?? 'GET',
      // The token is for this address and no other.
      redirect: 'error',
      headers: { 'authorization': `Bearer ${token}`, 'content-type': 'application/json' },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal: AbortSignal.timeout(CALL_MS),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') throw new HomeError('slow', 'Home Assistant is taking its time. It may still happen.')
    throw new HomeError('away', 'I can\'t reach Home Assistant.')
  }
  if (response.status === 401) throw new HomeError('token', 'Home Assistant doesn\'t let me in any more. It needs a new token, on the Smart home page.')
  if (!response.ok) {
    const said = await response.text().catch(() => '')
    problem('home assistant', new Error(`${path}: ${response.status} ${said.slice(0, 200)}`))
    throw new HomeError('refused', 'Home Assistant wouldn\'t do that.')
  }
  return response.json()
}

/** How these are right now. */
export async function statesOf(ids: string[]): Promise<HomeStates> {
  const out: HomeStates = new Map()
  if (ids.length > 8) {
    const wanted = new Set(ids)
    for (const s of (await call('states')) as RawState[]) if (wanted.has(s.entity_id)) out.set(s.entity_id, s)
    return out
  }
  await Promise.all(ids.map(async (id) => {
    const s = await call(`states/${encodeURIComponent(id)}`).catch((error) => {
      // One that was taken out since the copy was made isn't there; anything else is about all of them.
      if (error instanceof HomeError && error.why === 'refused') return null
      throw error
    }) as RawState | null
    if (s) out.set(id, s)
  }))
  return out
}

interface Call { service: string; data?: Record<string, unknown>; ids: string[] }
const domainOf = (d: HomeDevice) => d.id.split('.')[0]!

/** Which of Home Assistant's services does this for one device. Null when it can't. */
function serviceFor(d: HomeDevice, ask: HomeAsk, states: HomeStates): Omit<Call, 'ids'> | null {
  const domain = domainOf(d)
  const doing = ask.do as HomeDoing
  const now = states.get(d.id)
  const v = ask.value ?? 0
  switch (domain) {
    case 'light':
      if (doing === 'on' || doing === 'off') return { service: `light.turn_${doing}` }
      if (doing === 'level') return v === 0 ? { service: 'light.turn_off' } : d.can.dim ? { service: 'light.turn_on', data: { brightness_pct: v } } : null
      if (doing === 'up' || doing === 'down') {
        if (!d.can.dim) return null
        // Never all the way down to off: that isn't what "dim" asks for.
        const at = now?.state === 'on' ? Math.round((Number(now.attributes.brightness) || 0) / 2.55) : 0
        return { service: 'light.turn_on', data: { brightness_pct: doing === 'up' ? Math.min(100, at + 25) : Math.max(5, at - 25) } }
      }
      if (doing === 'colour') {
        const white = { warm: 2700, white: 4000, cool: 6000 }[ask.colour ?? '']
        if (white) return d.can.white ? { service: 'light.turn_on', data: { color_temp_kelvin: white } } : null
        return d.can.colour ? { service: 'light.turn_on', data: { color_name: ask.colour } } : null
      }
      return null
    case 'climate':
    case 'water_heater':
      if (doing === 'on' || doing === 'off') {
        if (domain === 'water_heater' || d.can.power) return { service: `${domain}.turn_${doing}` }
        const modes = (now?.attributes.hvac_modes as string[] | undefined) ?? []
        const mode = doing === 'off' ? 'off' : ['auto', 'heat_cool', 'heat', 'cool'].find((m) => modes.includes(m)) ?? modes.find((m) => m !== 'off')
        return mode ? { service: 'climate.set_hvac_mode', data: { hvac_mode: mode } } : null
      }
      if (doing === 'temperature') return { service: `${domain}.set_temperature`, data: { temperature: v } }
      if (doing === 'up' || doing === 'down') {
        const at = Number(now?.attributes.temperature)
        return at ? { service: `${domain}.set_temperature`, data: { temperature: at + (doing === 'up' ? 1 : -1) } } : null
      }
      return null
    case 'cover':
    case 'valve': {
      const thing = domain
      if (doing === 'open' || doing === 'close') return { service: `${thing}.${doing}_${thing}` }
      if (doing === 'stop') return { service: `${thing}.stop_${thing}` }
      if (doing === 'level') return v === 0 || v === 100 ? { service: `${thing}.${v ? 'open' : 'close'}_${thing}` } : d.can.position ? { service: `${thing}.set_${thing}_position`, data: { position: v } } : null
      return null
    }
    case 'fan':
      if (doing === 'on' || doing === 'off') return { service: `fan.turn_${doing}` }
      if (!d.can.speed) return null
      if (doing === 'level') return { service: 'fan.set_percentage', data: { percentage: v } }
      return doing === 'up' ? { service: 'fan.increase_speed' } : doing === 'down' ? { service: 'fan.decrease_speed' } : null
    case 'media_player':
      if (doing === 'on' || doing === 'off') return { service: `media_player.turn_${doing}` }
      if (doing === 'level') return { service: 'media_player.volume_set', data: { volume_level: v / 100 } }
      return doing === 'up' || doing === 'down' ? { service: `media_player.volume_${doing}` } : null
    case 'humidifier':
      return doing === 'level' ? { service: 'humidifier.set_humidity', data: { humidity: v } } : doing === 'on' || doing === 'off' ? { service: `humidifier.turn_${doing}` } : null
    case 'vacuum':
    case 'lawn_mower': {
      const mower = domain === 'lawn_mower'
      if (doing === 'on' || doing === 'start') return { service: mower ? 'lawn_mower.start_mowing' : 'vacuum.start' }
      if (doing === 'off' || doing === 'dock') return { service: mower ? 'lawn_mower.dock' : 'vacuum.return_to_base' }
      return doing === 'stop' ? { service: mower ? 'lawn_mower.pause' : 'vacuum.stop' } : null
    }
    case 'lock':
      return doing === 'lock' || doing === 'unlock' ? { service: `lock.${doing}` } : null
    case 'alarm_control_panel':
      // One that wants a code would refuse, and nobody should say a code out loud.
      if (now?.attributes.code_format && (doing === 'disarm' || now.attributes.code_arm_required !== false)) return null
      return doing === 'arm' ? { service: `alarm_control_panel.alarm_arm_${ask.mode ?? 'away'}` } : doing === 'disarm' ? { service: 'alarm_control_panel.alarm_disarm' } : null
    case 'scene':
      return { service: 'scene.turn_on' }
    case 'script':
      return { service: 'script.turn_on' }
    default:
      // A plug, a switch: on or off, and a gate on one is "opened" by switching it.
      if (doing === 'on' || doing === 'off') return { service: `${domain}.turn_${doing}` }
      return doing === 'open' || doing === 'close' ? { service: `${domain}.turn_${doing === 'open' ? 'on' : 'off'}` } : null
  }
}

/** What came of it: the line to say it with, and what goes in that line. */
export interface HomeResult { key: string; vars: Record<string, string>; bad?: boolean; figure?: number }

const cant: Partial<Record<HomeDoing, string>> = {
  level: 'can only be switched on and off', up: 'can only be switched on and off', down: 'can only be switched on and off', colour: 'can\'t change colour', temperature: 'can\'t be set to a temperature',
  arm: 'wants a code, and I don\'t have one', disarm: 'wants a code, and I don\'t have one', stop: 'can\'t be stopped',
}
const start = (s: string) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase())
const listed = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}` : items[0] ?? '')

/**
 * Carries out what was asked, or answers it. With `dry` nothing is switched. `ai`: it was the AI that
 * asked, which may be talked into things, so locks and gates are not for it.
 */
export async function doHome(ask: HomeAsk, o: { dry?: boolean; ai?: boolean; say?: (n: number) => string | null } = {}): Promise<HomeResult> {
  const known = homeCopy()
  const devices = ask.ids.map((id) => known?.devices.find((d) => d.id === id)).filter((d): d is HomeDevice => Boolean(d))
  const label = ask.label
  if (ask.trouble === 'unknown' || !known || !devices.length) return { key: 'home_unknown', vars: { devices: label }, bad: true }
  if (ask.trouble === 'where') return { key: 'home_where', vars: { devices: label } }
  if (ask.trouble === 'which') {
    const names = devices.slice(0, 5).map((d) => d.name)
    return { key: 'home_which', vars: { devices: label, items: `${listed(names)}${devices.length > 5 ? ', or another one' : ''}` } }
  }
  if (ask.trouble === 'later') return { key: 'home_later', vars: { devices: label }, bad: true }
  // Looked at again here: what is allowed may have changed since the sentence before.
  const guest = Boolean(guestAsking())
  const chosen = getSettings().home.devices
  const allowed = ask.ask ? devices : devices.filter((d) => mayUseDevice(d, chosen) && !(guest && d.careful))
  if (ask.trouble === 'denied' || !allowed.length) return { key: 'home_denied', vars: { devices: label }, bad: true }
  if (o.ai && ask.do && allowed.some((d) => d.careful)) return { key: 'home_plain', vars: { devices: label } }
  const scene = !ask.ask && allowed.every((d) => d.kind === 'scene')
  const starting = label.replace(/^the /, '')
  if (o.dry) return scene ? { key: 'home_scene', vars: { devices: starting } } : ask.ask ? { key: 'home_answer', vars: { devices: label, done: `(It looks up how ${label} ${allowed.length > 1 ? 'are' : 'is'}, and says so.)` } } : { key: 'home_done', vars: { devices: label, done: doneWords(ask, allowed) } }

  try {
    const states = scene ? new Map() as HomeStates : await statesOf(allowed.map((d) => d.id))
    if (ask.ask) {
      const r = ask.ask === 'value' ? states.get(allowed[0]!.id) : undefined
      const figure = r && !isGone(r) ? reading(allowed[0]!, r)?.value : undefined
      return { key: 'home_answer', vars: { devices: label, done: answerWords(ask, allowed, states, o.say ?? String) }, figure }
    }
    const gone = scene ? [] : allowed.filter((d) => isGone(states.get(d.id)))
    let here = allowed.filter((d) => !gone.includes(d))
    if (!here.length) return { key: 'home_failed', vars: { devices: label, reason: goneWords(gone) }, bad: true }
    // "Dim the kitchen" is about the lamps that are on.
    if (ask.do === 'down' && here.every((d) => d.kind === 'light')) {
      const lit = here.filter((d) => stateOf(d, states.get(d.id)!, 'on') === 'on')
      if (!lit.length) return { key: 'home_cant', vars: { devices: label, reason: `${start(label)} ${here.length > 1 || /[^s]s$/.test(label) ? 'are' : 'is'} off.` }, bad: true }
      here = lit
    }
    const calls = new Map<string, Call>()
    const did: HomeDevice[] = []
    for (const d of here) {
      const c = serviceFor(d, ask, states)
      if (!c) continue
      did.push(d)
      const key = JSON.stringify([c.service, c.data])
      const same = calls.get(key)
      if (same) same.ids.push(d.id)
      else calls.set(key, { ...c, ids: [d.id] })
    }
    if (!did.length) return { key: 'home_cant', vars: { devices: label, reason: `${start(label)} ${cant[ask.do!] ?? 'can\'t do that'}.` }, bad: true }
    const outcomes = await Promise.allSettled([...calls.values()].map((c) => call(`services/${c.service.replace('.', '/')}`, { method: 'POST', body: { entity_id: c.ids, ...c.data } })))
    const failed = outcomes.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failed.length === outcomes.length) throw failed[0]!.reason
    if (scene) return { key: 'home_scene', vars: { devices: starting } }
    const half = failed.length ? ' Not all of it worked.' : ''
    return { key: 'home_done', vars: { devices: label, done: `${doneWords(did.length === 1 && /^everything\b/.test(label) ? { ...ask, label: theDevice(did[0]!.name) } : ask, did)}${gone.length ? ` ${goneWords(gone)}` : ''}${half}` } }
  } catch (error) {
    if (!(error instanceof HomeError)) problem('home assistant', error)
    return { key: 'home_failed', vars: { devices: label, reason: error instanceof HomeError ? error.message : 'Something went wrong with Home Assistant.' }, bad: true }
  }
}

/** For the Smart home page. */
export function homeOverview() {
  const { url, token, devices } = getSettings().home
  const known = homeCopy()
  const room = (d: HomeDevice) => known?.areas.find((a) => a.id === d.area)?.name ?? null
  return {
    connected: Boolean(url && token),
    url,
    name: known?.name ?? '',
    version: known?.version ?? '',
    at: known?.at ?? null,
    trouble,
    /** What can be switched. Sensors are only counted: there is nothing to choose about them. */
    devices: (known?.devices ?? []).filter((d) => !d.asked).map((d) => ({ id: d.id, name: d.name, aliases: d.aliases, kind: d.kind, room: room(d), careful: d.careful, dims: Boolean(d.can.dim), on: mayUseDevice(d, devices) })),
    sensors: (known?.devices ?? []).filter((d) => d.asked).length,
    rooms: known?.areas.map((a) => a.name) ?? [],
  }
}
export type HomeOverview = ReturnType<typeof homeOverview>
