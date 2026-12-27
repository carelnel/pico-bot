// Rooms: where each robot stands, and the sentences that are about a place ("mute the kitchen",
// "tell the lounge that dinner is ready", "play some jazz everywhere").
//
// A sentence is only taken when the place in it is really known: a room, one of the other robots by
// name, or everyone. "Tell my sister that I'm late" has none of those, so it stays the AI's.
import type { CommandMatch } from './commands'
import { normalizeHeard, numberIn } from './commands'

/** Offered to pick from when a robot is given a room. Any other name can be typed. */
export const commonRooms = ['Kitchen', 'Lounge', 'Bedroom', 'Study', 'Office', 'Dining room', 'Kids\' room', 'Guest room', 'Workshop', 'Garage', 'Hallway', 'Patio'] as const

/** Words for the same room, for when somebody says one and the robot was given the other. */
const alike: string[][] = [
  ['lounge', 'living room', 'sitting room', 'tv room', 'family room', 'front room'],
  ['study', 'office', 'home office'],
  ['kids room', 'childrens room', 'nursery', 'playroom'],
  ['guest room', 'spare room', 'guest bedroom', 'spare bedroom'],
  ['workshop', 'workbench'],
  ['hallway', 'hall', 'passage', 'landing', 'entrance'],
  ['patio', 'stoep', 'veranda', 'balcony', 'porch', 'braai room'],
  ['bathroom', 'loo'],
  ['dining room', 'dining area'],
  ['kitchen', 'kitchenette'],
]

export const MAX_ROOM = 30
/** A room's name tidied up: one space between words, a capital in front, not too long. */
export const tidyRoom = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, MAX_ROOM).trim().replace(/^./, (c) => c.toUpperCase())

/** A place somebody named. */
export interface Place {
  kind: 'everyone' | 'room' | 'robot'
  /** The room's name, the robot's id, or '' for everyone. */
  id: string
  name: string
}

/** What there is to choose from: the rooms robots are in, and the robots by name. */
export interface Places {
  rooms: string[]
  robots: { id: string; name: string }[]
}

/** What can be done to every robot in a place at once. */
export const roomActions = ['mute', 'unmute', 'louder', 'quieter', 'volume', 'dim', 'brighten', 'brightness', 'play', 'music_stop', 'sleep', 'wake'] as const
export type RoomAction = (typeof roomActions)[number]

const plain = (s: string) => s.toLowerCase().replace(/[’‘']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Whether two names mean the same room: "living room" and "lounge", "guest" and "guest room". Both tidied already. */
export const sameRoom = (a: string, b: string): boolean => a === b || a === `${b} room` || b === `${a} room` || alike.some((g) => g.includes(a) && g.includes(b))
const isEveryone = /^(?:everyone|everybody|everywhere|(?:all|every)(?: of)?(?: the| my| our)?(?: other)? (?:robots?|rooms?|bots?)|all of them|the whole (?:house|place|family)|(?:the )?(?:other|others|other robots?|other rooms?)|the house)$/

/** The place a few words name, or null. A common room no robot is in still counts: the answer to that is "nobody is there". */
export function placeOf(said: string, places?: Places): Place | null {
  const bare = said.toLowerCase().replace(/[’‘]/g, '\'').replace(/\s+/g, ' ').trim()
  if (!bare) return null
  if (isEveryone.test(bare)) return { kind: 'everyone', id: '', name: 'everyone' }
  const words = plain(bare).replace(/^(?:the|my|our) /, '')
  const short = words.replace(/ (?:robot|bot|one)$/, '')
  const rooms = places?.rooms ?? [...commonRooms]
  const robot = places?.robots.find((r) => plain(r.name) === words || plain(r.name) === short)
  const same = (a: string, b: string) => a === b || a === `${b} room`
  const inUse = rooms.find((r) => same(plain(r), short) || same(short, plain(r)))
  if (inUse) return { kind: 'room', id: inUse, name: inUse }
  if (robot) return { kind: 'robot', id: robot.id, name: robot.name }
  const family = alike.find((g) => g.includes(short))
  const near = family && rooms.find((r) => family.includes(plain(r)))
  if (near) return { kind: 'room', id: near, name: near }
  const known = family?.includes(short) || commonRooms.some((r) => plain(r) === short)
  return known ? { kind: 'room', id: tidyRoom(short), name: tidyRoom(short) } : null
}

/** "The kitchen and the lounge": every place in it, or null when one of them is no place. */
export function placesOf(said: string, places?: Places): Place[] | null {
  const whole = placeOf(said, places)
  if (whole) return [whole]
  const parts = said.split(/ and |, | & /)
  if (parts.length < 2 || parts.length > 4) return null
  const list = parts.map((p) => placeOf(p, places))
  return list.every((p): p is Place => p !== null) ? list : null
}

/** A sentence that begins with a place: the place, and how many words it took. The longest one wins. */
function leading(text: string, places?: Places): { at: Place[]; words: number } | null {
  const words = text.split(' ')
  for (let n = Math.min(9, words.length - 1); n >= 1; n--) {
    const at = placesOf(words.slice(0, n).join(' '), places)
    if (at) return { at, words: n }
  }
  return null
}

const inUse = (at: Place[], places?: Places) => !places || at.some((p) => p.kind !== 'room' || places.rooms.includes(p.id))

/** How a message begins when it is not one: "tell everyone a joke", "tell the kitchen about yourself", "tell everyone what you can do". */
const notAMessage = /^(?:(?:a|an|another|some|one|more|the) (?:\w+ )?(?:jokes?|story|stories|riddles?|facts?|poem|time|date|weather|news|secret)\b|about\b|something\b|what (?:you|time|day)\b|who you\b|how (?:you|to)\b|your\b|jokes?\b|stories\b|again\b|off$|apart$|to (?:me|us)$)/

/** "Tell the kitchen dinner is ready, please": the "please" is for the robot that is asked, not part of the message. */
const withoutPlease = (s: string) => s.replace(/,? (?:please|thanks|thank you)[.!]*$/i, '')

/** Turns "if they want tea" into words for the people it is asked of. */
const askedOf = (text: string) => text.replace(/\bthey're\b/g, 'you\'re').replace(/\bthey(?= (?:have|are|were|want|need|can|could|would|will|do|did|like|know|\w+ed\b))/g, 'you').replace(/\btheir\b/g, 'your').replace(/\bthem\b/g, 'you').replace(/\bthey\b/g, 'you')

/**
 * The end of what was heard, as it was heard (capitals, commas and all), after the first `words`
 * words of the tidied sentence `t`. Falls back to the tidied words when the two can't be laid side by side.
 */
function asSaid(heard: string, t: string, words: number): string {
  const all = t.split(' ')
  const rest = all.slice(words).join(' ')
  const flat = heard.replace(/[’‘]/g, '\'')
  const head = all.slice(0, words).map((w) => w.replace(/[^\w']/g, '')).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const m = new RegExp(`\\b${head.join('[^\\w\']+')}(?![\\w'])[\\s,:;.-]*`, 'i').exec(flat)
  const tail = m ? flat.slice(m.index + m[0].length).trim() : ''
  return tail || rest
}

/** A message ready to be said: a capital in front, a full stop at the end, no "please" for the robot itself. */
function message(text: string): string {
  const t = text.replace(/^["“”']+|["“”']+$/g, '').replace(/\s+/g, ' ').trim().replace(/[\s,;:]+$/, '').slice(0, 300)
  return t ? `${t[0]!.toUpperCase()}${t.slice(1)}${/[.!?…]$/.test(t) ? '' : '.'}` : ''
}

/** "Tell the kitchen that dinner is ready", "announce that we're leaving", "ask the study if they want tea". */
function matchAnnounce(heard: string, t: string, places?: Places): CommandMatch | null {
  const words = (s: string) => s.split(' ').filter(Boolean).length
  const make = (at: Place[], skip: number, how: (s: string) => string = (s) => s): CommandMatch | null => {
    const text = message(how(asSaid(heard, t, skip)))
    return text ? { key: 'announce', text, places: at } : null
  }
  let m = /^(?:(?:go and |go )?(tell|inform|warn|remind|message|call)|(let)|(ask)) (.+)$/.exec(t)
  if (m) {
    const verb = m[1] ?? m[2] ?? m[3]!
    const at = leading(m[4]!, places)
    if (!at) return null
    let skip = words(t.slice(0, t.length - m[4]!.length)) + at.words
    let rest = m[4]!.split(' ').slice(at.words).join(' ')
    if (verb === 'let') {
      if (!/^know /.test(rest)) return null
      rest = rest.slice(5)
      skip += 1
    }
    if (verb === 'ask') {
      const question = /^(?:if|whether|what|where|who|when|why|how|which)(?:'s|'re)? .+/.exec(rest)
      if (question) return make(at.at, skip, (s) => `Someone wants to know ${askedOf(s[0]!.toLowerCase() + s.slice(1)).replace(/\?+$/, '')}`)
      return /^to .+/.test(rest) ? make(at.at, skip + 1) : null
    }
    if (/^(?:that|to|it's|its) .+/.test(rest)) {
      const drop = /^that /.test(rest) || (/^to /.test(rest) && !/^to (?:me|us|him|her|them|the|my|our)\b/.test(rest))
      return make(at.at, skip + (drop ? 1 : 0), /^to /.test(rest) ? undefined : withoutPlease)
    }
    // Without "that": "tell the kitchen dinner is ready". Two words at least, and none of the things it tells itself.
    return verb !== 'call' && words(rest) >= 2 && !notAMessage.test(rest) ? make(at.at, skip, withoutPlease) : null
  }
  // "Announce in the kitchen that dinner is ready", "announce to everyone we're leaving".
  m = /^(?:announce|broadcast|make an announcement|say)( (?:to|in|on)) (.+)$/.exec(t)
  if (m) {
    const at = leading(m[2]!, places)
    if (at) {
      const rest = m[2]!.split(' ').slice(at.words).join(' ')
      const that = /^(?:that|saying) /.test(rest) ? 1 : 0
      const skip = words(t) - words(m[2]!) + at.words + that
      if (words(t) > skip) return make(at.at, skip)
    }
  }
  // "Announce that dinner is ready", with or without "in the kitchen" at the end.
  m = /^(?:announce|broadcast|make an announcement)(?: (that|saying))? (.+)$/.exec(t)
  if (m) {
    const skip = words(t) - words(m[2]!)
    const end = /^(.+) (?:to|in) (.+?)$/.exec(m[2]!)
    const at = end ? placesOf(end[2]!, places) : null
    if (at) return make(at, skip, (s) => s.replace(/^(.+)\s(?:to|in)\s.+$/i, '$1'))
    return make([{ kind: 'everyone', id: '', name: 'everyone' }], skip)
  }
  // "Say good night to the kids' room". ("Say hello to everyone" is meant for the people in front of it.)
  m = /^say (.+) (?:to|in) (.+)$/.exec(t)
  if (m) {
    const at = placesOf(m[2]!, places)
    if (at && !at.some((p) => p.kind === 'everyone')) return make(at, 1, (s) => s.replace(/^(.+)\s(?:to|in)\s.+$/i, '$1'))
  }
  return null
}

const cap = '(.+?)'
/** The ways to ask for something in a place. The first group is the place, unless `music` says otherwise. */
const doings: [RoomAction, RegExp][] = [
  ['mute', new RegExp(`^(?:mute|silence|quieten|shut up) ${cap}$`)],
  ['mute', new RegExp(`^(?:be quiet|quiet|silence|mute|no sound|no talking)(?: please)? in ${cap}$`)],
  ['unmute', new RegExp(`^(?:unmute|un-mute) (?:in )?${cap}$`)],
  ['unmute', new RegExp(`^(?:let|allow) ${cap} (?:to )?(?:speak|talk)(?: again)?$`)],
  ['louder', new RegExp(`^(?:louder|volume up|turn (?:it|the volume|the sound) up|turn up the (?:volume|sound)) (?:in|for|on) ${cap}$`)],
  ['louder', new RegExp(`^(?:make ${cap} louder|turn (?:up ${cap}|${cap} up))$`)],
  ['quieter', new RegExp(`^(?:quieter|volume down|turn (?:it|the volume|the sound) down|turn down the (?:volume|sound)) (?:in|for|on) ${cap}$`)],
  ['quieter', new RegExp(`^(?:make ${cap} quieter|turn (?:down ${cap}|${cap} down))$`)],
  ['dim', new RegExp(`^(?:dim|darken) (?:(?:the )?(?:screens?|faces?|robots?|brightness) in )?${cap}(?: down)?$`)],
  ['dim', new RegExp(`^(?:dimmer|darker) in ${cap}$|^make ${cap} (?:dimmer|darker)$`)],
  ['brighten', new RegExp(`^(?:brighten|undim|un-dim) (?:up )?(?:(?:the )?(?:screens?|faces?|robots?) in )?${cap}(?: up)?$`)],
  ['brighten', new RegExp(`^brighter in ${cap}$|^make ${cap} brighter$`)],
  ['music_stop', new RegExp(`^(?:stop|pause|turn off|switch off) (?:the )?(?:music|radio|song|playing) (?:in|on) ${cap}$`)],
  ['music_stop', new RegExp(`^(?:stop|pause|turn off|switch off) ${cap}'s (?:music|radio)$`)],
  ['music_stop', new RegExp(`^stop (?:the )?music ${cap}$`)],
  ['sleep', new RegExp(`^(?:put|send) ${cap} (?:to (?:sleep|bed))$`)],
  ['sleep', new RegExp(`^(?:go to sleep|sleep) (?:in )?${cap}$`)],
  ['wake', new RegExp(`^wake (?:up ${cap}|${cap} up)$`)],
]

function matchDoing(t: string, places?: Places): CommandMatch | null {
  // "Set the volume in the kitchen to forty", "volume forty percent in the kitchen", "kitchen volume to forty".
  const n = /^(?:set |turn |put |change )?(?:the )?(volume|brightness)(?: level)? (?:in|for|on|of) (.+?) (?:to|at) (.+)$/.exec(t)
    ?? /^(?:set |turn |put |change )?(.+?)(?:'s)? (volume|brightness)(?: level)? (?:to|at) (.+)$/.exec(t)
  if (n) {
    const first = n[1] === 'volume' || n[1] === 'brightness'
    const at = placesOf(first ? n[2]! : n[1]!, places)
    const value = numberIn(n[3]!)
    if (at && value !== null && value >= 0 && value <= 100) return { key: 'room_do', target: first ? n[1]! : n[2]!, numbers: [value], places: at }
  }
  for (const [action, re] of doings) {
    const m = re.exec(t)
    const at = m && placesOf(m.slice(1).find(Boolean)!, places)
    // "Wake everyone up" may be about the people: only rooms and robots, there.
    if (at && !(action === 'wake' && at.some((p) => p.kind === 'everyone') && !/robot/.test(t))) return { key: 'room_do', target: action, places: at }
  }
  // "Play some jazz in the kitchen", "put music on in the lounge", "play music everywhere".
  const p = /^(?:play|put on) (.+?) in (.+)$/.exec(t) ?? /^put (.+?) on in (.+)$/.exec(t) ?? /^(?:play|put on|put) (.+?)(?: on)? (everywhere|on (?:all|every)(?: the| my)? robots?)$/.exec(t)
  if (p) {
    const at = placesOf(p[2]!.replace(/^on /, ''), places)
    // Only where a robot really is: "play a song in the kitchen" with no such room stays a search for a song.
    if (at && inUse(at, places) && !/^(?:me|it|him|her|yourself|a (?:game|quiz|show)|hide)\b/.test(p[1]!)) {
      const text = p[1]!.replace(/^(?:some|a bit of|a little|the song|songs by|music by|the station)\s+/, '')
      return { key: 'room_do', target: 'play', text: /^(?:music|tunes|a song|something|the music|songs)$/.test(text) ? '' : text, places: at }
    }
  }
  return null
}

/** A sentence about a place, or null. `places` are the rooms and robots there are; without them, the common rooms. */
export function matchPlaces(heard: string, robotName: string, names: string[], places?: Places): CommandMatch | null {
  const t = normalizeHeard(heard, robotName, names)
  // "Which room are you in?", "you're in the kitchen now".
  if (/^(?:which|what) room (?:are you|is this|are we)(?: in)?$|^where are you(?: (?:standing|right now|at))?$/.test(t)) return { key: 'room_which' }
  const here = /^(?:you'?re|you are|you live|you'?re now|you are now|your room is|you'?ve moved to|i(?:'?ve| have)? (?:moved|put) you (?:to|in|into)|this is|this room is|you'?re living)(?: now)?(?: in)? (.+?)(?: robot)?$/.exec(t)
  if (here && /^(?:the |my |our )/.test(here[1]!)) {
    const at = placeOf(here[1]!, places)
    if (at?.kind === 'room') return { key: 'room_set', places: [at] }
  }
  // A message keeps its words as they were said, "please" and "now" at the end too, so it is looked for in the whole sentence.
  return matchDoing(t, places) ?? matchAnnounce(heard, normalizeHeard(heard, robotName, names, false), places)
}

/** "the kitchen", "the kitchen and Moss", "everyone". */
export function placeWords(at: Place[]): string {
  if (at.some((p) => p.kind === 'everyone')) return 'everyone'
  const list = at.map((p) => (p.kind === 'robot' ? p.name : theRoom(p.name)))
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? 'nobody'
}
/** A room in a sentence: "the kitchen", but "Sam's room" and "Upstairs" as they are. */
export function theRoom(name: string): string {
  const common = commonRooms.some((r) => r.toLowerCase() === name.toLowerCase()) || alike.flat().includes(plain(name))
  if (common) return `the ${name.toLowerCase()}`
  if (/['’]s?\s/.test(name) || /^(?:the|my|our|upstairs|downstairs|outside|inside|home|work)\b/i.test(name)) return name.replace(/^(The|My|Our|Upstairs|Downstairs|Outside|Inside)\b/, (w) => w.toLowerCase())
  return `the ${name}`
}
