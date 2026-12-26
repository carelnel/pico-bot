// The lights and other devices in the house, as Home Assistant knows them: what they are, which room
// they are in, and which ones a sentence is about ("turn off the kitchen lights", "is the garage door
// open?"). Plain rules, like the rest of the built-in commands. Fetching them and switching them is in
// server/utils/home.ts.
import type { CommandMatch } from './commands'
import { normalizeHeard, numberIn } from './commands'
import { distance, soundOf } from './hearing'
import { sameRoom } from './rooms'

export const homeKinds = [
  { key: 'light', label: 'Lights' },
  { key: 'switch', label: 'Plugs and switches' },
  { key: 'fan', label: 'Fans' },
  { key: 'cover', label: 'Blinds, curtains and doors' },
  { key: 'climate', label: 'Heating and cooling' },
  { key: 'media', label: 'TVs and speakers' },
  { key: 'vacuum', label: 'Vacuums' },
  { key: 'valve', label: 'Water valves' },
  { key: 'lock', label: 'Locks' },
  { key: 'alarm', label: 'Alarms and sirens' },
  { key: 'scene', label: 'Scenes and scripts' },
  { key: 'sensor', label: 'Sensors' },
] as const
export type HomeKind = (typeof homeKinds)[number]['key']

export interface HomeDevice {
  /** Home Assistant's own name for it: "light.kitchen_counter". */
  id: string
  name: string
  /** Other names given to it in Home Assistant. */
  aliases: string[]
  kind: HomeKind
  /** The room, by the id it has in Home Assistant. */
  area: string | null
  /** Home Assistant's finer sort: "garage", "blind", "temperature". */
  type: string
  /** Something that keeps the house shut or safe. */
  careful: boolean
  can: { dim?: boolean; colour?: boolean; white?: boolean; position?: boolean; speed?: boolean; power?: boolean }
  /** A group: the ones in it. */
  members?: string[]
  /** Only told by a robot, never switched: a sensor. */
  asked?: boolean
}
export interface HomeArea {
  id: string
  name: string
  aliases: string[]
  floor: string | null
}
export interface HomeFloor {
  id: string
  name: string
  aliases: string[]
}
export interface Home {
  devices: HomeDevice[]
  areas: HomeArea[]
  floors: HomeFloor[]
}

/** The house as one robot sees it, for understanding a sentence. */
export interface KnownHome extends Home {
  /** Which of them it may switch. */
  may: (d: HomeDevice) => boolean
  /** The room the robot stands in, by the name it was given in the portal. */
  room?: string | null
  /** Rooms with a robot in them: "dim the bedroom" is about that robot. */
  robotRooms?: string[]
}

export const homeDoings = ['on', 'off', 'open', 'close', 'stop', 'lock', 'unlock', 'up', 'down', 'level', 'colour', 'temperature', 'start', 'dock', 'arm', 'disarm'] as const
export type HomeDoing = (typeof homeDoings)[number]
export type HomeQuestion = 'on' | 'off' | 'open' | 'closed' | 'locked' | 'unlocked' | 'value'

/** Why a sentence about the house can't simply be carried out. */
export type HomeTrouble =
  /** Several fit, and it isn't clear which is meant. */
  | 'which'
  /** "The lights", without a room, in a house with several. */
  | 'where'
  /** It isn't allowed to touch that one. */
  | 'denied'
  /** Nothing has that name. */
  | 'unknown'
  /** At another time than now. */
  | 'later'

export interface HomeAsk {
  do?: HomeDoing
  ask?: HomeQuestion
  /** The devices it is about; for "which" and "where", the ones to choose from. */
  ids: string[]
  /** How to call them in a sentence: "the kitchen lights". */
  label: string
  /** A percentage, or degrees. */
  value?: number
  colour?: string
  /** For the alarm: which way to arm it. */
  mode?: 'home' | 'away' | 'night'
  /** "Which lights are on?": names the ones that are. "Any" and "all" want a yes or a no. */
  want?: 'list' | 'any' | 'all'
  trouble?: HomeTrouble
}

// --- what Home Assistant sends, made into the above --------------------------------------------------

export interface RawState { entity_id: string; state: string; attributes: Record<string, unknown> }
export interface RawEntity { entity_id: string; area_id: string | null; device_id: string | null; entity_category: string | null; hidden_by: string | null; disabled_by: string | null; aliases?: (string | null)[] }
export interface RawHome {
  states: RawState[]
  entities: RawEntity[]
  devices: { id: string; area_id: string | null }[]
  areas: { area_id: string; name: string; aliases?: string[]; floor_id?: string | null }[]
  floors: { floor_id: string; name: string; aliases?: string[] }[]
}

const kindOf: Record<string, HomeKind> = {
  light: 'light', switch: 'switch', input_boolean: 'switch', fan: 'fan', humidifier: 'switch', cover: 'cover', climate: 'climate', water_heater: 'climate', media_player: 'media',
  vacuum: 'vacuum', lawn_mower: 'vacuum', valve: 'valve', lock: 'lock', alarm_control_panel: 'alarm', siren: 'alarm', scene: 'scene', script: 'scene', sensor: 'sensor', binary_sensor: 'sensor',
}
/** The sensors worth asking about. The rest (signal strength, firmware versions) would only get in the way. */
const usefulSensors = new Set(['temperature', 'humidity', 'power', 'energy', 'illuminance', 'carbon_dioxide', 'carbon_monoxide', 'pm25', 'pressure', 'battery', 'moisture', 'door', 'window', 'opening', 'garage_door', 'lock', 'motion', 'occupancy', 'presence', 'smoke', 'gas', 'problem', 'water', 'volume_storage'])
const doorTypes = new Set(['door', 'window', 'opening', 'garage_door'])
/** Words in a name that say it opens the house up, whatever Home Assistant calls it: many a gate is "just a switch". */
const carefulName = /\b(?:gates?|garage|door lock|front door|back door|locks?|alarm|siren|unlock)\b/i
const lightName = /\b(?:lights?|lamps?|bulbs?|lighting|downlights?|spotlights?|chandelier|led strip)\b/i

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())) : [])

export function buildHome(raw: RawHome): Home {
  const registered = new Map(raw.entities.map((e) => [e.entity_id, e]))
  const areaOf = new Map(raw.devices.map((d) => [d.id, d.area_id]))
  const devices: HomeDevice[] = []
  for (const s of raw.states) {
    const domain = s.entity_id.split('.')[0]!
    const kind = kindOf[domain]
    const e = registered.get(s.entity_id)
    // The switches that belong to a device's own settings ("LED indicator", "child lock") are not what anybody means.
    if (!kind || e?.hidden_by || e?.disabled_by || e?.entity_category) continue
    const a = s.attributes
    const type = typeof a.device_class === 'string' ? a.device_class : ''
    if (kind === 'sensor' && !usefulSensors.has(type)) continue
    const name = (typeof a.friendly_name === 'string' ? a.friendly_name.trim() : '') || s.entity_id.split('.')[1]!.replace(/_/g, ' ')
    const modes = strings(a.supported_color_modes)
    const features = Number(a.supported_features) || 0
    // A plug or a wall switch with a light on it is a light to everybody in the house.
    const real: HomeKind = kind === 'switch' && domain !== 'humidifier' && lightName.test(name) ? 'light' : kind
    const careful = kind === 'lock' || kind === 'alarm' || kind === 'valve' || (kind === 'cover' && ['garage', 'door', 'gate'].includes(type)) || (kind !== 'sensor' && real !== 'light' && carefulName.test(name))
    const members = strings(a.entity_id)
    const aliases = strings(e?.aliases)
    devices.push({
      id: s.entity_id, name: name.slice(0, 80), aliases: aliases.map((x) => x.slice(0, 80)), kind: real, type, careful,
      area: e?.area_id ?? (e?.device_id ? areaOf.get(e.device_id) ?? null : null),
      can: {
        ...(domain === 'light' && modes.some((m) => m !== 'onoff') ? { dim: true } : {}),
        ...(modes.some((m) => ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(m)) ? { colour: true } : {}),
        ...(modes.some((m) => ['color_temp', 'hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(m)) ? { white: true } : {}),
        ...(kind === 'cover' && features & 4 ? { position: true } : {}),
        ...(domain === 'fan' && features & 1 ? { speed: true } : {}),
        ...(domain === 'climate' && features & 384 ? { power: true } : {}),
      },
      ...(members.length && kind !== 'scene' ? { members } : {}),
      ...(kind === 'sensor' ? { asked: true } : {}),
    })
  }
  devices.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return {
    devices,
    areas: raw.areas.map((a) => ({ id: a.area_id, name: a.name, aliases: strings(a.aliases), floor: a.floor_id ?? null })),
    floors: raw.floors.map((f) => ({ id: f.floor_id, name: f.name, aliases: strings(f.aliases) })),
  }
}

/** Whether robots may switch it: what was chosen for it, and otherwise everything that doesn't open the house up. */
export const mayUseDevice = (d: Pick<HomeDevice, 'id' | 'careful'>, chosen: Record<string, boolean>): boolean => chosen[d.id] ?? !d.careful

// --- words -------------------------------------------------------------------------------------------

const plain = (s: string) => s.toLowerCase().replace(/[’‘']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const single = (w: string) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)
const toWords = (s: string) => plain(s).split(' ').filter(Boolean).map(single)

/** What people call each kind, one word or two. */
const kindWords: [RegExp, (d: HomeDevice) => boolean][] = [
  [/^(?:lights?|lamps?|bulbs?|lighting)$/, (d) => d.kind === 'light'],
  [/^(?:plugs?|sockets?|switch(?:es)?|outlets?)$/, (d) => d.kind === 'switch'],
  [/^fans?$/, (d) => d.kind === 'fan'],
  [/^(?:blinds?|curtains?|shutters?|shades?|drapes)$/, (d) => d.kind === 'cover' && !d.careful && !['window', 'damper'].includes(d.type)],
  [/^garage(?: doors?)?$/, (d) => (d.kind === 'cover' || d.kind === 'switch') && (d.type === 'garage' || /\bgarage\b/i.test(d.name))],
  [/^gates?$/, (d) => (d.kind === 'cover' || d.kind === 'switch') && (d.type === 'gate' || /\bgates?\b/i.test(d.name))],
  [/^(?:heating|thermostats?|heaters?|radiators?|air ?con(?:ditioner|ditioning)?|ac|a c|climate)$/, (d) => d.id.startsWith('climate.')],
  [/^(?:geyser|boiler|water heater|hot water)$/, (d) => d.id.startsWith('water_heater.') || (d.kind === 'switch' && /\b(?:geyser|boiler|water heater|hot water)\b/i.test(d.name))],
  [/^(?:tvs?|telly|televisions?)$/, (d) => d.kind === 'media' && (d.type === 'tv' || /\b(?:tv|television|telly)\b/i.test(d.name))],
  [/^speakers?$/, (d) => d.kind === 'media' && d.type !== 'tv'],
  [/^(?:vacuums?|vacuum cleaner|hoover|robot vacuum|roomba)$/, (d) => d.kind === 'vacuum' && !d.id.startsWith('lawn_mower.')],
  [/^(?:lawn ?mower|mower)$/, (d) => d.id.startsWith('lawn_mower.')],
  [/^locks?$/, (d) => d.kind === 'lock'],
  [/^doors?$/, (d) => d.kind === 'lock' || ['door', 'garage_door', 'garage'].includes(d.type)],
  [/^windows?$/, (d) => d.type === 'window' || (d.kind === 'cover' && /\bwindows?\b/i.test(d.name))],
  [/^(?:house |home |burglar |security )?alarm$/, (d) => d.id.startsWith('alarm_control_panel.')],
]
const kindNamed = (words: string) => kindWords.find(([re]) => re.test(words))?.[1]
const isPlural = (said: string) => /\b(?:lights|lamps|bulbs|lighting|plugs|sockets|switches|outlets|fans|blinds|curtains|shutters|shades|drapes|heaters|radiators|thermostats|tvs|televisions|speakers|locks|doors|windows|gates|vacuums)$/.test(said)

/** Things a sentence with "turn off" can be about that are the robot's own. */
const ownThings = /^(?:it|that|this|them|those|these|you|yourself|me|us|music|the music|sound|volume|alarm|alarms|timer|timers|screen|face|brightness|notifications|do not disturb|conversation|conversation mode|chest|night ?light|torch|flashlight|speech|voice|microphone|mic|wake word|demo|demo mode|focus|focus mode|stopwatch|countdown|noise|white noise|rain|page|story|quiz|game|mode)$/

/** Every name a device goes by, tidied up. Worked out once for each. */
const namesCache = new WeakMap<HomeDevice, string[]>()
function namesOf(d: HomeDevice): string[] {
  let names = namesCache.get(d)
  if (!names) namesCache.set(d, (names = [d.name, ...d.aliases].map(plain).filter(Boolean)))
  return names
}

interface Spot { name: string; areas: string[]; said: string[] }
/** The rooms and floors, by all their names. */
function spots(home: Home): Spot[] {
  return [
    ...home.areas.map((a) => ({ name: a.name, areas: [a.id], said: [a.name, ...a.aliases].map(plain).filter(Boolean) })),
    ...home.floors.map((f) => ({ name: f.name, areas: home.areas.filter((a) => a.floor === f.id).map((a) => a.id), said: [f.name, ...f.aliases].map(plain).filter(Boolean) })),
  ]
}
const findSpot = (home: Home, said: string): Spot | undefined => {
  const p = plain(said)
  const all = spots(home)
  return all.find((s) => s.said.includes(p)) ?? all.find((s) => s.said.some((n) => sameRoom(n, p)))
}

/** The devices in a room. One that was never given a room counts by its name: "Kitchen left" is in the kitchen. */
function inSpot(home: Home, spot: Spot): HomeDevice[] {
  return home.devices.filter((d) => (d.area ? spot.areas.includes(d.area) : namesOf(d).some((n) => spot.said.some((s) => n.startsWith(`${s} `)))))
}

/** A group and the ones in it are the same lamps: the ones in it are enough. */
const withoutGroups = (list: HomeDevice[]) => list.filter((d) => !d.members?.length || !d.members.every((m) => list.some((x) => x.id === m)))

const areaName = (home: Home, id: string | null) => home.areas.find((a) => a.id === id)?.name

/** "the kitchen counter", but "Sam's lamp" as it is. */
export function theDevice(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/)
  if (/^(?:the|my|our)$/i.test(first!) || /['’]s?$/.test(first!)) return name.replace(/^(The|My|Our)\b/, (w) => w.toLowerCase())
  // A capital that only starts the name goes; "TV" and "Kitchen Lights" in a name that is all capitals stay as they sound.
  const low = (w: string) => (/^\p{Lu}\p{Ll}+$/u.test(w) ? w.toLowerCase() : w)
  return `the ${[low(first!), ...rest.map(low)].join(' ')}`
}

interface Found { list: HomeDevice[]; label: string; trouble?: HomeTrouble }

/** Which devices some words mean. `fits` says which kinds the verb can be about; `bare` what a room by itself stands for ("turn off the kitchen"). */
function find(home: KnownHome, words: string, fits: (d: HomeDevice) => boolean, bare: ((d: HomeDevice) => boolean) | null, near: boolean): Found | null {
  const all = /^(?:all|every|both|each)\b/.test(words) || / everywhere$/.test(words)
  const said = words.replace(/ everywhere$/, '').replace(/^(?:(?:all|every|each|both|any|of|the|my|our|your|a|an|some)\s+)+/, '').replace(/\s+(?:too|as well|again)$/, '').trim()
  if (!said) return null
  const p = plain(said)
  const pool = home.devices.filter(fits)
  const labelled = (list: HomeDevice[], label: string): Found => ({ list: withoutGroups(list), label })
  const one = (list: HomeDevice[]): Found => labelled(list, list.length === 1 ? theDevice(list[0]!.name) : `the ${p}`)
  /** In the robot's own room, when the same name is in several. */
  const mine = home.room ? findSpot(home, home.room) : undefined
  const nearest = (list: HomeDevice[]) => {
    const here = mine && list.filter((d) => d.area && mine.areas.includes(d.area))
    return here?.length ? here : list
  }

  // 1. By its very name. (A speaker that is called "Kitchen" is not what "turn off the kitchen" means.)
  const spot = findSpot(home, said)
  const joined = p.replace(/ /g, '')
  const exact = pool.filter((d) => namesOf(d).some((n) => n === p || n.replace(/ /g, '') === joined) && !(spot && d.kind !== 'light'))
  if (exact.length && !all) return one(nearest(exact))

  // 2. Everything, or a room by itself.
  const everything = /^(?:everything|the whole house|the house|whole house)(?: (?:in|on|at) (.+))?$/.exec(said)
  if (everything && bare) {
    const at = everything[1] ? findSpot(home, everything[1].replace(/^(?:the|my|our) /, '')) : null
    if (everything[1] && !at) return null
    const list = (at ? inSpot(home, at) : home.devices).filter((d) => fits(d) && ['light', 'fan', 'media'].includes(d.kind))
    return list.length ? labelled(list, at ? `the lights, fans and players in ${theRoomName(at.name)}` : 'all lights, fans and players') : null
  }
  if (spot && bare) {
    const list = inSpot(home, spot).filter((d) => fits(d) && bare(d))
    if (list.length) return labelled(list, bare === isLight ? `the ${spot.name.toLowerCase()} lights` : `everything in ${theRoomName(spot.name)}`)
  }

  // 3. A room and a kind: "kitchen lights", "lights in the kitchen", "the kitchen's lights".
  const back = /^(.+?) (?:in|on|at|of|from) (?:the |my |our )?(.+)$/.exec(said)
  const splits: [string, string][] = []
  if (back) splits.push([back[2]!, back[1]!])
  const parts = said.replace(/'s\b/g, '').split(' ')
  for (let n = parts.length - 1; n >= 1; n--) splits.push([parts.slice(0, n).join(' '), parts.slice(n).join(' ')])
  // ("The lights upstairs".)
  for (let n = 1; n < parts.length; n++) splits.push([parts.slice(n).join(' '), parts.slice(0, n).join(' ')])
  for (const [where, what] of splits) {
    const at = findSpot(home, where)
    const kind = at && kindNamed(what)
    if (!at || !kind) continue
    const list = inSpot(home, at).filter((d) => fits(d) && kind(d))
    if (list.length) return labelled(list, list.length === 1 ? theDevice(list[0]!.name) : `the ${at.name.toLowerCase()} ${what}`)
  }

  // 4. A kind by itself: the ones in the robot's room, or the only one there is.
  const kind = kindNamed(said)
  if (kind) {
    const list = pool.filter(kind)
    if (!list.length) return null
    if (all) return labelled(list, `all the ${said}`)
    const here = mine ? inSpot(home, mine).filter((d) => list.includes(d)) : []
    if (here.length) return labelled(here, here.length === 1 ? theDevice(here[0]!.name) : `the ${said}`)
    const real = withoutGroups(list)
    if (real.length === 1) return one(real)
    // "Turn on the light", to a robot that doesn't know where it is, has always meant its own.
    if (/^(?:light|lamp)$/.test(said)) return null
    return { list: real, label: `the ${said}`, trouble: isPlural(said) ? 'where' : 'which' }
  }

  // 5. Some of the words of its name: "the counter light" is "Kitchen counter", in the kitchen.
  const tokens = toWords(said.replace(/ (?:in|on|at|of|from) (?:the |my |our )?/g, ' '))
  const kinds = tokens.map((w) => kindNamed(w))
  const telling = tokens.filter((_, i) => !kinds[i])
  if (telling.length) {
    const hits = pool.filter((d) => {
      const room = areaName(home, d.area)
      const own = new Set(namesOf(d).flatMap(toWords))
      const around = new Set(room ? toWords(room) : [])
      return telling.some((w) => own.has(w)) && tokens.every((w, i) => own.has(w) || (kinds[i] ? kinds[i]!(d) : around.has(w)))
    })
    if (hits.length === 1) return one(hits)
    const real = withoutGroups(nearest(hits))
    if (real.length === 1) return one(real)
    if (real.length) return all || isPlural(said) ? labelled(real, `the ${p}`) : { list: real, label: `the ${p}`, trouble: 'which' }
  }

  // 6. The same with words that were misheard. Never for what opens the house up.
  if (near) {
    const respelled = respell(home, p)
    if (respelled && respelled !== p) return find(home, `${all ? 'all ' : ''}${respelled}`, fits, bare, false)
  }
  return null
}

/** Puts words that nothing in the house has right, when they sound like one that something does: "kitchen count a" is "kitchen counter". */
function respell(home: Home, said: string): string | null {
  const vocabulary = new Set([...home.devices.flatMap(namesOf), ...spots(home).flatMap((s) => s.said)].flatMap((n) => n.split(' ')).filter((w) => w.length >= 4))
  const known = (w: string) => w.length < 3 || vocabulary.has(w) || vocabulary.has(`${w}s`) || vocabulary.has(single(w)) || Boolean(kindNamed(w))
  const like = (w: string, split = false) => {
    if (w.length < 4) return undefined
    let best: { word: string; off: number } | undefined
    for (const v of vocabulary) {
      const off = distance(w, v, 4)
      if (off <= (soundOf(w) === soundOf(v) && w[0] === v[0] ? 3 : split || w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0) && (!best || off < best.off)) best = { word: v, off }
    }
    return best?.word
  }
  const words = said.split(' ')
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    const [w, next] = [words[i]!, words[i + 1]]
    const joined = next && (!known(w) || w.length < 3 || next.length < 3) && !kindNamed(next) ? like(w + next, true) : undefined
    if (joined) {
      out.push(joined)
      i++
    } else out.push(known(w) ? w : like(w) ?? w)
  }
  return out.join(' ')
}

const isLight = (d: HomeDevice) => d.kind === 'light'
const theRoomName = (name: string) => (/^(?:the|my|our|upstairs|downstairs|outside|inside)\b/i.test(name) || /['’]s?\b/.test(name) ? name.replace(/^\p{Lu}(?=\p{Ll}+$)/u, (c) => c.toLowerCase()) : `the ${/^\p{Lu}\p{Ll}*(?: \p{Lu}?\p{Ll}+)*$/u.test(name) ? name.toLowerCase() : name}`)

/** The same for a list with "and" in it, and with "except" at the end. */
function target(home: KnownHome, words: string, fits: (d: HomeDevice) => boolean, bare: ((d: HomeDevice) => boolean) | null, near: boolean, last?: HomeAsk | null): Found | null {
  if (last && /^(?:it|that|them|those|these|that one|both|both of them|all of them)$/.test(words)) {
    const list = home.devices.filter((d) => last.ids.includes(d.id) && fits(d))
    return list.length ? { list, label: last.label } : null
  }
  const but = /^(.+?) (?:except(?: for)?|but not|apart from|other than|besides) (.+)$/.exec(words)
  if (but) {
    const [whole, not] = [target(home, but[1]!, fits, bare, near), target(home, but[2]!, fits, bare, near)]
    if (!whole || !not || not.trouble) return null
    const left = whole.trouble && whole.trouble !== 'where' ? [] : whole.list.filter((d) => !not.list.some((x) => x.id === d.id || x.members?.includes(d.id)) && !d.members?.some((m) => not.list.some((x) => x.id === m)))
    return left.length ? { list: left, label: `${whole.label} except ${not.label}` } : null
  }
  const whole = find(home, words, fits, bare, false)
  if (whole) return whole
  const pieces = words.split(/ and (?:also )?(?:the |my |our )?|, /)
  if (pieces.length > 1 && pieces.length <= 6) {
    // "The kitchen and bedroom blinds": the kind at the end is for all of them.
    const end = pieces.at(-1)!.split(' ').at(-1)!
    const found = pieces.map((piece) => (kindNamed(end) && find(home, `${piece} ${end}`, fits, null, near)) || find(home, piece, fits, bare, near))
    if (found.every((f): f is Found => Boolean(f) && !f!.trouble)) {
      const list = [...new Set((found as Found[]).flatMap((f) => f.list))]
      const labels = (found as Found[]).map((f) => f.label)
      return { list: withoutGroups(list), label: `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` }
    }
    return null
  }
  return near ? find(home, words, fits, bare, true) : null
}

// --- sentences ---------------------------------------------------------------------------------------

const switchable = (d: HomeDevice) => !d.asked && !['cover', 'lock', 'alarm'].includes(d.kind)
const openable = (d: HomeDevice) => d.kind === 'cover' || d.kind === 'valve' || (d.careful && d.kind === 'switch')
const colours: Record<string, string> = { 'light blue': 'lightblue', 'dark blue': 'darkblue', 'light green': 'lightgreen', 'warm white': 'warm', 'warm': 'warm', 'soft white': 'warm', 'cool white': 'cool', 'cold white': 'cool', 'cool': 'cool', 'daylight': 'cool', 'white': 'white', 'hot pink': 'hotpink' }
for (const c of ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'violet', 'turquoise', 'cyan', 'magenta', 'teal', 'gold', 'indigo', 'lime', 'salmon', 'coral', 'lavender']) colours[c] = c
export const colourWords = (key: string): string => Object.entries(colours).find(([, v]) => v === key)?.[0] ?? key

const later = /^(.+?),? (?:in (?:about )?(?:\w+ ){1,4}(?:seconds?|minutes?|hours?)|for (?:about )?(?:\w+ ){1,4}(?:seconds?|minutes?|hours?)|(?:at|until|after|before|when|every|once|if) .+|tomorrow.*|tonight|later)$/

/** What was said, made into something to do. Undefined when it isn't about switching something. */
interface Order { do: HomeDoing; what: string; value?: number; colour?: string; mode?: HomeAsk['mode']; fits: (d: HomeDevice) => boolean; bare?: ((d: HomeDevice) => boolean) | null; /** Only when it is called exactly that. */ named?: boolean }

function orders(said: string): Order[] {
  const out: Order[] = []
  // "Switch the light on in the kitchen", "make it warmer in the bedroom": the room belongs with the thing.
  const t = said
    .replace(/^((?:turn|switch|put) .+) (on|off) (in|at) (.+)$/, '$1 $3 $4 $2')
    .replace(/^make it ((?:a (?:bit|little) )?(?:warmer|cooler|colder|hotter|brighter|dimmer|darker)) in (.+)$/, 'make $2 $1')
  let m = /^(?:turn|switch|put|power|shut) (on|off) (.+)$/.exec(t) ?? null
  if (m) out.push({ do: m[1] as 'on' | 'off', what: m[2]!, fits: switchable, bare: isLight })
  m = /^(?:turn|switch|put|power|shut|leave|get|have) (.+?) (on|off)(?: again)?$/.exec(t) ?? /^(.+?) (on|off)$/.exec(t)
  if (m && !out.length) out.push({ do: m[2] as 'on' | 'off', what: m[1]!, fits: switchable, bare: isLight })
  m = /^(?:kill|cut) (.+)$/.exec(t)
  if (m) out.push({ do: 'off', what: m[1]!, fits: isLight, bare: isLight })
  m = /^light (?:up )?(.+)$/.exec(t)
  if (m) out.push({ do: 'on', what: m[1]!, fits: isLight, bare: isLight })

  m = /^(?:open|close|shut|raise|lower)(?: up)? (.+?) (?:half ?way|half)$/.exec(t) ?? /^half (?:open|close) (.+)$/.exec(t)
  if (m) return [{ do: 'level', what: m[1]!, value: 50, fits: (d) => d.kind === 'cover', bare: (d) => d.kind === 'cover' }]
  m = /^(open|close|shut|raise|lower)(?: up)? (.+?)(?: up| down)?$/.exec(t) ?? null
  if (m) out.push({ do: m[1] === 'open' || m[1] === 'raise' ? 'open' : 'close', what: m[2]!, fits: openable, bare: (d) => d.kind === 'cover' })
  m = /^(?:put|pull|roll) (.+?) (up|down)$/.exec(t) ?? null
  if (m) out.push({ do: m[2] === 'up' ? 'open' : 'close', what: m[1]!, fits: (d) => d.kind === 'cover' })
  m = /^(?:stop|halt) (.+)$/.exec(t)
  if (m) out.push({ do: 'stop', what: m[1]!, fits: (d) => d.kind === 'cover' || d.kind === 'vacuum' })
  m = /^(lock|unlock)(?: up)? (.+)$/.exec(t)
  if (m) out.push({ do: m[1] as 'lock' | 'unlock', what: m[2]!, fits: (d) => d.kind === 'lock', bare: (d) => d.kind === 'lock' })
  m = /^(arm|disarm) (.+?)(?: (?:in|to|for|on))?(?: (home|away|night|stay))?(?: mode)?$/.exec(t)
  if (m) out.push({ do: m[1] as 'arm' | 'disarm', what: /^(?:the |my )?(?:house|home|system)$/.test(m[2]!) ? 'the alarm' : m[2]!, mode: m[3] === 'stay' ? 'home' : (m[3] as HomeAsk['mode']), fits: (d) => d.id.startsWith('alarm_control_panel.') })

  // How bright, how warm, how far open.
  const holds = (d: HomeDevice) => ['light', 'fan', 'cover', 'climate', 'media'].includes(d.kind) || d.id.startsWith('humidifier.')
  m = /^(?:set|turn|put|change|make|dim|brighten|open|close|bring|lower|raise)?(?: (?:up|down))? ?(.+?)(?: (?:brightness|temperature|volume|speed|position))?(?: (?:up|down))? (?:to|at) (?:about )?(.+?)(?: (percent|per cent|degrees?(?: celsius| fahrenheit)?|open|closed|bright(?:ness)?))?$/.exec(t)
    ?? /^(?:set|make|dim|put) (.+?) ([\w-]+)(?: (percent|per cent|degrees?))?$/.exec(t)
  const n = m ? (/^(?:half|halfway|half way|half brightness)$/.test(m[2]!) ? 50 : /^(?:full|maximum|max|full brightness|the maximum)$/.test(m[2]!) ? 100 : /^(?:minimum|min|the minimum)$/.test(m[2]!) ? 5 : numberIn(m[2]!)) : null
  if (m && n !== null && n >= 0 && n <= 110) {
    const what = m[1]!.replace(/^(?:the )?(?:brightness|temperature|volume|speed|position) (?:of|in|on|for) /, '')
    const degrees = /^degree/.test(m[3] ?? '') || /\btemperature\b/.test(t)
    out.push(degrees
      ? { do: 'temperature', what, value: n, fits: (d) => d.kind === 'climate', bare: (d) => d.kind === 'climate' }
      : { do: 'level', what, value: Math.min(100, m[3] === 'closed' ? 100 - n : n), fits: holds, bare: isLight })
  }
  m = /^(?:set|turn|make|change|put) (.+?)(?: colou?r)?(?: to| in)? (light blue|dark blue|light green|warm white|soft white|cool white|cold white|hot pink|\w+)$/.exec(t)
  if (m && colours[m[2]!] && !(m[2] === 'warm' || m[2] === 'cool')) {
    // "Turn the counter light blue" is a blue counter light, and "turn the counter light light blue" is not.
    const split = m[2]!.startsWith('light ') && !/\b(?:lights?|lamps?|to|them|it)$/.test(t.slice(0, t.length - m[2]!.length).trim())
    out.push({ do: 'colour', what: split ? `${m[1]} light` : m[1]!, colour: colours[split ? m[2]!.slice(6) : m[2]!], fits: isLight, bare: isLight })
  }

  m = /^(dim|brighten|darken)(?: up| down)? (.+?)(?: up| down)?(?: a (?:bit|little|touch|notch))?$/.exec(t)
  if (m) out.push({ do: m[1] === 'brighten' ? 'up' : 'down', what: m[2]!, fits: isLight, bare: isLight })
  m = /^(?:make|turn|get) (.+?) (?:a (?:bit|little|touch|lot) )?(brighter|dimmer|darker|warmer|hotter|cooler|colder|louder|quieter|softer|faster|slower)$/.exec(t)
  if (m) {
    const heat = /warm|hot|cool|cold/.test(m[2]!)
    const kind = heat ? 'climate' : /loud|quiet|soft/.test(m[2]!) ? 'media' : /fast|slow/.test(m[2]!) ? 'fan' : 'light'
    out.push({ do: /brighter|warm|hot|loud|fast/.test(m[2]!) ? 'up' : 'down', what: m[1]!, fits: (d) => d.kind === kind, bare: (d) => d.kind === kind })
  }
  m = /^turn (up|down) (.+?)(?: a (?:bit|little|touch|notch))?$/.exec(t)
  const w = m ? null : /^turn (.+?) (up|down)(?: a (?:bit|little|touch|notch))?$/.exec(t)
  if (m ?? w) out.push({ do: (m ? m[1] : w![2]) as 'up' | 'down', what: m ? m[2]! : w![1]!, fits: (d) => ['light', 'fan', 'climate', 'media'].includes(d.kind), bare: isLight })

  // Scenes and scripts, and things that go about by themselves.
  m = /^(?:start|run) (.+)$/.exec(t)
  if (m) out.push({ do: 'start', what: m[1]!, fits: (d) => d.kind === 'vacuum' })
  m = /^(?:send|bring) (.+?) (?:home|back|back home|to (?:its|the) (?:dock|base|station|charger))$|^dock (.+)$/.exec(t)
  if (m) out.push({ do: 'dock', what: (m[1] ?? m[2])!, fits: (d) => d.kind === 'vacuum' })
  if (/^(?:start vacuuming|vacuum(?: the (?:house|floor|floors|place))?)$/.test(t)) out.push({ do: 'start', what: 'the vacuum', fits: (d) => d.kind === 'vacuum' })
  m = /^(?:activate|start|run|play|set|trigger|do|switch to|change to|put on|turn on|go to)(?: the| my)?(?: (?:scene|script))? (.+?)(?: (?:scene|script|mode|please))?$/.exec(t)
  if (m) out.push({ do: 'on', what: m[1]!, fits: (d) => d.kind === 'scene', named: true })
  return out
}

/** Everyday words that get in the way of a name: "turn on the light in the kitchen please" and such. */
const tidy = (t: string) => t.replace(/^(?:can you |could you |please |just |now |go ahead and |i want you to |i'?d like you to |let'?s )+/, '').replace(/ (?:please|now|for me|right now|then)$/, '').trim()

function matchOrder(t: string, home: KnownHome, last?: HomeAsk | null): HomeAsk | null {
  for (const o of orders(t)) {
    const what = o.what.trim()
    const pronoun = /^(?:it|that|them|those|these|that one|both|both of them|all of them)$/.test(what)
    const bareWhat = what.replace(/^(?:(?:the|my|your|our) )+/, '')
    // "Turn off the alarm" is the one that wakes you; a robot's own lamp is its chest. Only a device of that very name comes first.
    const exactly = () => home.devices.some((d) => o.fits(d) && namesOf(d).includes(plain(bareWhat)))
    if (pronoun ? !last : !(o.do === 'arm' || o.do === 'disarm') && (/^your /.test(what) || ownThings.test(bareWhat) || bareWhat === 'lamp') && !(exactly() && !ownThings.test(bareWhat))) continue
    // "Dim the bedroom" with a robot there is about that robot.
    if (['up', 'down', 'level'].includes(o.do) && home.robotRooms?.some((r) => sameRoom(plain(r), plain(bareWhat)))) continue
    const near = !['unlock', 'open', 'disarm'].includes(o.do)
    const found = o.named
      ? (() => {
          const list = home.devices.filter((d) => o.fits(d) && namesOf(d).some((n) => n === plain(bareWhat) || n.replace(/ (?:scene|script|mode)$/, '') === plain(bareWhat)))
          return list.length ? { list: list.slice(0, 1), label: theDevice(list[0]!.name) } as Found : null
        })()
      : target(home, what, o.fits, o.bare ?? null, near, last)
    if (!found) continue
    const { list, label, trouble } = found
    const rest = { value: o.value, colour: o.colour, mode: o.mode }
    // "Set the heating to 21" is degrees, whether or not anybody says so.
    let doing: HomeDoing = o.do
    if (doing === 'level' && list.every((d) => d.kind === 'climate')) doing = 'temperature'
    if (list.every((d) => d.kind === 'valve') && (doing === 'on' || doing === 'off')) doing = doing === 'on' ? 'open' : 'close'
    const allowed = list.filter(home.may)
    if (!allowed.length) return { do: doing, ...rest, ids: list.map((d) => d.id), label: list.length === 1 ? theDevice(list[0]!.name) : label, trouble: 'denied' }
    // Of the several it could be, only one may be used: that one.
    if (trouble === 'which' && allowed.length === 1) return { do: doing, ...rest, ids: [allowed[0]!.id], label: theDevice(allowed[0]!.name) }
    return { do: doing, ...rest, ids: allowed.map((d) => d.id), label, ...(trouble ? { trouble } : {}) }
  }
  return null
}

const stateWords: Record<string, HomeQuestion> = { on: 'on', off: 'off', open: 'open', opened: 'open', closed: 'closed', shut: 'closed', locked: 'locked', unlocked: 'unlocked', running: 'on' }
const forState = (ask: HomeQuestion) => (d: HomeDevice): boolean => {
  if (ask === 'on' || ask === 'off') return switchable(d) && d.kind !== 'scene'
  if (ask === 'locked' || ask === 'unlocked') return d.kind === 'lock' || d.type === 'lock'
  return (d.kind === 'cover' || d.kind === 'valve') || (d.kind === 'sensor' && doorTypes.has(d.type))
}
const readings: [RegExp, string][] = [
  [/^(?:temperature|temp)$/, 'temperature'], [/^humidity$/, 'humidity'], [/^(?:power|power use|power usage|consumption)$/, 'power'], [/^(?:co2|carbon dioxide|co2 level)$/, 'carbon_dioxide'], [/^(?:brightness|light level)$/, 'illuminance'], [/^battery(?: level)?$/, 'battery'],
]

function matchQuestion(t: string, home: KnownHome, last?: HomeAsk | null): HomeAsk | null {
  const ask = (state: HomeQuestion, what: string, want?: HomeAsk['want']): HomeAsk | null => {
    const bareWhat = what.replace(/^(?:(?:the|my|our|any|all|all of|some) )+/, '')
    if (/^your /.test(what) || ownThings.test(bareWhat) && !(last && /^(?:it|that|them|those)$/.test(bareWhat))) return null
    let found = target(home, what, forState(state), state === 'on' || state === 'off' ? isLight : forState(state), true, last)
    // "Is the front door open?" with only a lock on it: whether it is locked is the next best answer.
    if (!found && (state === 'open' || state === 'closed')) found = target(home, what, (d) => d.kind === 'lock', null, true, last)
    if (!found) return null
    // Asked about "the lights" in general, or about one of several: it can simply go through them.
    const several = found.trouble === 'where' || found.trouble === 'which'
    return { ask: state, ids: found.list.map((d) => d.id), label: found.label, ...(want ?? several ? { want: want ?? (isPlural(bareWhat) ? 'list' : undefined) } : {}) }
  }
  let m = /^(?:is|are) (?:there )?(.+?) (?:still |currently |already )?(on|off|open|opened|closed|shut|locked|unlocked|running)(?: (?:now|right now|at the moment|still))?$/.exec(t)
  if (m) {
    const want = /^(?:any|any of)\b/.test(m[1]!) ? 'any' : /^(?:all|every|everything)\b/.test(m[1]!) ? 'all' : undefined
    if (/^(?:everything|all)$/.test(m[1]!)) {
      const list = home.devices.filter(forState(stateWords[m[2]!]!)).filter((d) => !['on', 'off'].includes(m![2]!) || d.kind === 'light')
      return list.length ? { ask: stateWords[m[2]!]!, ids: list.map((d) => d.id), label: 'everything', want: 'all' } : null
    }
    return ask(stateWords[m[2]!]!, m[1]!, want)
  }
  m = /^are (?:there )?any (.+?) (on|off|open|closed|locked|unlocked)(?: in (.+))?$/.exec(t)
  if (m) return ask(stateWords[m[2]!]!, m[3] ? `${m[1]} in ${m[3]}` : m[1]!, 'any')
  m = /^(?:what|which)(?: of)?(?: the| my)? (.+?) (?:are|is|did i leave|have i left) (?:still )?(on|off|open|closed|shut|locked|unlocked)(?: in (.+?))?(?: right now| now| at the moment)?$/.exec(t)
  if (m) return ask(stateWords[m[2]!]!, `all ${m[1]}${m[3] ? ` in ${m[3]}` : ''}`, 'list')
  m = /^(?:did|have) i (?:left |leave |forgotten |forget )(.+?) (on|open|unlocked)$/.exec(t)
  if (m) return ask(stateWords[m[2]!]!, m[1]!)
  m = /^(?:did|have) i (lock|locked|close|closed|shut) (.+)$/.exec(t) ?? null
  if (m) return ask(/lock/.test(m[1]!) ? 'locked' : 'closed', m[2]!)
  m = /^(?:did|have) i (?:turn|turned|switch|switched) (?:off (.+)|(.+) off)$/.exec(t)
  if (m) return ask('off', (m[1] ?? m[2])!)

  // "What's the temperature in the bedroom?", "how warm is the bedroom?", "what's the geyser power?"
  const measure = (type: string, where: string): HomeAsk | null => {
    const at = findSpot(home, where.replace(/^(?:the|my|our) /, ''))
    const kind = (d: HomeDevice) => d.type === type && d.kind === 'sensor'
    if (!at) {
      const found = target(home, `${where.replace(/^(?:the|my|our) /, '')} ${type.replace(/_/g, ' ')}`, kind, null, true) ?? target(home, where, kind, null, true)
      return found ? { ask: 'value', ids: [found.list[0]!.id], label: found.label } : null
    }
    const inside = inSpot(home, at)
    const hit = inside.find(kind) ?? (type === 'temperature' ? inside.find((d) => d.kind === 'climate') : undefined)
    return hit ? { ask: 'value', ids: [hit.id], label: theRoomName(at.name) } : null
  }
  m = /^how (warm|cold|hot|humid) is (?:it )?(?:in )?(.+?)(?: right now| now)?$/.exec(t)
  if (m) return measure(m[1] === 'humid' ? 'humidity' : 'temperature', m[2]!)
  m = /^(?:what'?s|what is|tell me|check) (?:the )?(temperature|temp|humidity|power|power use|power usage|co2|carbon dioxide|co2 level|brightness|light level|battery|battery level) (?:in|of|on|for|at) (.+?)(?: right now| now)?$/.exec(t)
  if (m) return measure(readings.find(([re]) => re.test(m![1]!))![1], m[2]!)
  m = /^how much power (?:is|does) (.+?) (?:using|use|drawing|draw|pulling)$/.exec(t)
  if (m) return measure('power', m[1]!)
  m = /^(?:what'?s|what is|tell me|check) (?:the |my )?(.+?)(?: (?:state|status|reading|level))?(?: at| right now| now)?$/.exec(t)
  if (m) {
    const hit = home.devices.find((d) => d.kind === 'sensor' && namesOf(d).includes(plain(m![1]!)))
    if (hit) return { ask: 'value', ids: [hit.id], label: theDevice(hit.name) }
  }
  return null
}

const asMatch = (home: HomeAsk): CommandMatch => ({ key: home.ask ? 'home_ask' : home.ids.length === 1 && /^(?:scene|script)\./.test(home.ids[0]!) ? 'home_scene' : 'home_do', home })

/** A sentence about the devices in the house, or null. */
export function matchHome(heard: string, robotName: string, names: string[], home: KnownHome | undefined): CommandMatch | null {
  if (!home?.devices.length) return null
  const t = tidy(normalizeHeard(heard, robotName, names))
  if (!t || t.split(' ').length > 24) return null
  const ask = matchOrder(t, home) ?? matchQuestion(t, home)
  if (ask) return asMatch(ask)
  // "Turn on the heater for ten minutes": switching it on and leaving it on would be wrong.
  const m = later.exec(t)
  const now = m && matchOrder(m[1]!, home)
  return now && !now.trouble ? asMatch({ ...now, trouble: 'later' }) : null
}

/** "Turn it off", "a bit brighter", "and the bedroom?", and the answer to "which one?", after something about the house. */
export function followHome(t: string, last: HomeAsk, home: KnownHome | undefined): CommandMatch | null {
  if (!home) return null
  const said = tidy(t).replace(/^(?:(?:and|also|then|oh|no|actually|sorry|i mean(?:t)?|now),? )+/, '')
  if (last.trouble === 'which' || last.trouble === 'where') {
    if (/^(?:none|neither|nothing|no|no thanks|cancel(?: that)?|never ?mind|forget it|leave (?:it|them))$/.test(said)) return { key: 'stop' }
    const { trouble: _, ...before } = last
    const pool = home.devices.filter((d) => last.ids.includes(d.id))
    if (/^(?:all|both|everywhere|everything|everyone|all of them|both of them|the lot|the whole house|in (?:the whole house|every room))$/.test(said)) return asMatch(before)
    const nth = ({ first: 0, second: 1, third: 2, last: pool.length - 1 } as Record<string, number>)[said.replace(/^the /, '').replace(/ one$/, '')]
    if (nth !== undefined && pool[nth]) return asMatch({ ...before, ids: [pool[nth]!.id], label: theDevice(pool[nth]!.name) })
    const words = said.replace(/^(?:in|on|at) /, '').replace(/ (?:one|ones|please)$/, '')
    const found = target({ ...home, devices: pool }, words, () => true, () => true, true)
    if (found && !found.trouble) return asMatch({ ...before, ids: found.list.map((d) => d.id), label: found.list.length === 1 ? theDevice(found.list[0]!.name) : found.label })
    return null
  }
  if (last.trouble && last.trouble !== 'later') return null
  const undone: Partial<Record<HomeDoing, HomeDoing>> = { on: 'off', off: 'on', open: 'close', close: 'open', up: 'down', down: 'up', lock: 'unlock', arm: 'disarm' }
  if (last.do && /^(?:(?:cancel|undo|scrap|reverse) (?:that|it)|undo|change (?:it|that|them) back|(?:turn|switch|put) (?:it|that|them) back(?: again)?|i didn'?t mean that)$/.test(said)) {
    const back = undone[last.do]
    return back ? asMatch({ ...last, do: back, trouble: undefined }) : null
  }
  const nudge = /^(?:a (?:bit|little|touch) )?(more|brighter|dimmer|darker|less|warmer|cooler|colder|hotter|louder|quieter|faster|slower)(?: (?:please|still))?$|^(?:still )?too (dark|bright|cold|hot|warm|loud|quiet)$/.exec(said)
  if (nudge && last.do) {
    const word = nudge[1] ?? nudge[2]!
    const up = nudge[1] ? (word === 'more' ? last.do !== 'down' : word === 'less' ? last.do === 'down' : /brighter|warmer|hotter|louder|faster/.test(word)) : /dark|cold|quiet/.test(word)
    const ids = home.devices.filter((d) => last.ids.includes(d.id) && ['light', 'climate', 'media', 'fan'].includes(d.kind)).map((d) => d.id)
    return ids.length ? asMatch({ do: up ? 'up' : 'down', ids, label: last.label }) : null
  }
  // "Off again", "to thirty percent", "blue": the thing it was about goes in front.
  const order = matchOrder(said, home, last) ?? (/^(?:on|off)(?: again)?$|^(?:to )?[\w ]+ (?:percent|degrees)$|^(?:make (?:it|them) )?(?:red|orange|yellow|green|blue|purple|pink|white|warm white|cool white)$/.test(said) ? matchOrder(`set it ${/percent|degrees/.test(said) && !said.startsWith('to ') ? 'to ' : ''}${said.replace(/ again$/, '')}`.replace(/^set it (on|off)$/, 'turn it $1'), home, last) : null)
  if (order) return asMatch(order)
  const question = matchQuestion(said, home, last)
  if (question) return asMatch(question)
  // "And the bedroom?": the same again, somewhere else.
  const next = /^(?:and|also|what about|how about|and what about|the same (?:for|in)|do the same (?:for|in)) (?:in )?(.+?)(?: too| as well)?$/.exec(tidy(t))
  if (next) {
    if (last.ask && last.ask !== 'value') return withMatch(matchQuestion(`is ${next[1]} ${last.ask}`, home))
    if (last.ask) return withMatch(matchQuestion(`how warm is ${next[1]}`, home))
    const found = last.do && target(home, next[1]!, last.do === 'on' || last.do === 'off' ? switchable : (d) => home.devices.some((x) => last.ids.includes(x.id) && x.kind === d.kind), isLight, true)
    if (found && last.do) {
      const allowed = found.list.filter(home.may)
      return asMatch({ do: last.do, value: last.value, colour: last.colour, ids: (allowed.length ? allowed : found.list).map((d) => d.id), label: found.label, ...(allowed.length ? (found.trouble ? { trouble: found.trouble } : {}) : { trouble: 'denied' as const }) })
    }
  }
  return null
}
const withMatch = (ask: HomeAsk | null) => (ask ? asMatch(ask) : null)

/** "Turn on the disco ball", when nothing in the house is called that. For when nobody else can make sense of it either. */
export function unknownDevice(heard: string, robotName: string, names: string[], home: KnownHome | undefined): CommandMatch | null {
  if (!home?.devices.length) return null
  const t = tidy(normalizeHeard(heard, robotName, names))
  const m = /^(?:turn|switch|power) (on|off) (.+)$/.exec(t) ?? /^(?:turn|switch|power) (.+) (on|off)$/.exec(t)
  if (!m) return null
  const [state, what] = m[1] === 'on' || m[1] === 'off' ? [m[1], m[2]!] : [m[2]!, m[1]!]
  if (ownThings.test(what.replace(/^(?:the|my) /, '')) || /^your /.test(what) || what.split(' ').length > 6) return null
  return asMatch({ do: state as 'on' | 'off', ids: [], label: /^(?:the|my|our|all|every) /.test(what) ? what.replace(/^my /, 'your ') : `the ${what}`, trouble: 'unknown' })
}
