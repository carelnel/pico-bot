// Working out what somebody wants from the robot, beyond the exact phrases on the cheat sheet:
//   - words the microphone got wrong ("set a time or for to minutes"),
//   - several things in one breath ("set a timer for ten minutes and add milk to the list"),
//   - a few words that lean on what was just said ("and tomorrow?", "make it fifteen", "cancel that").
// Everything here is plain rules, so it works with the AI switched off and costs nothing. What it
// can't place is left for the AI.

import type { CommandMatch, Known } from './commands'
import { matchCommand, normalizeHeard, numberIn, parseDuration, recase, rules } from './commands'
import type { Correction } from './hearing'
import { applyCorrections, distance, expand, fixName, respellings, restore, soundOf } from './hearing'
import { periodIn } from './facts'
import { matchEventChange, onlyWhen } from './events'
import { matchUnknownList } from './lists'
import { takeLength } from './sounds'
import { parseWhen } from './when'
import { cityZones } from './extras'
import { followHome, unknownDevice } from './home'

/** The last thing the robot did, for sentences that only make sense after it. */
export interface LastCommand {
  match: CommandMatch
  /** When, in milliseconds. Follow-ups only count for a short while. */
  at: number
  /** A sum's answer, so "plus ten" can carry on from it. */
  result?: number
}

export interface UnderstandOptions {
  robotName?: string
  personalityNames?: string[]
  now?: Date
  /** The real moment (ms), when `now` is a wall-clock date in another zone: how old `last` is. */
  clock?: number
  corrections?: Correction[]
  last?: LastCommand | null
  /** Names of the owner's own lists and calendar events, and of the rooms and the other robots, so that they are recognised. */
  known?: Known
  /** Music is playing: "louder" and "next" are about the music. */
  musicPlaying?: boolean
}

export type Via = 'exact' | 'respelled' | 'sound' | 'follow-up'

export interface Understood {
  /** One command, or several when several things were asked. */
  matches: CommandMatch[]
  /** How it was recognised, for the history and the test scores. */
  via: Via
  /** The sentence after the owner's corrections and the name fix: what the AI should be given. */
  text: string
}

const FOLLOW_UP_MS = 2 * 60_000

// --- sounds-like, for the fixed phrases -----------------------------------------------------------

let phraseSounds: Map<string, { key: string; phrase: string }> | null = null
/** Every fixed phrase, by how it sounds. Built once, the first time something isn't recognised. */
function sounds() {
  if (phraseSounds) return phraseSounds
  phraseSounds = new Map()
  for (const [key, re] of rules) {
    for (const phrase of expand(re.source)) {
      const s = soundOf(phrase.replace(/'/g, ''))
      if (s.length >= 2 && !phraseSounds.has(s)) phraseSounds.set(s, { key, phrase })
    }
  }
  return phraseSounds
}

/**
 * A fixed phrase that sounds the same as this sentence ("good knight", "what's the whether like").
 * The letters have to be close as well: "tomorrow" has the consonants of "dimmer" and is nothing like it.
 */
function bySound(t: string): string | null {
  // A sentence with a number in it is not a fixed phrase.
  if (t.split(' ').length > 8 || /\d/.test(t)) return null
  const plain = t.replace(/'/g, '')
  const s = soundOf(plain)
  if (s.length < 2) return null
  const hit = sounds().get(s)
  if (!hit) return null
  const a = plain.replace(/[\s-]/g, '')
  const b = hit.phrase.replace(/[\s'-]/g, '')
  return distance(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) * 0.34)) ? hit.key : null
}

// --- one request ----------------------------------------------------------------------------------

const again = /^(?:and )?(?:(?:tell me |give me |do |do it |play |ask me )?(?:another|another one|one more|one more time|once more|again|and again|more|some more|encore|next|next one|do it again|do that again|go again|the same again))$/
const repeatable = new Set(['joke', 'fact', 'coin', 'dice', 'story', 'riddle', 'quiz_start', 'pick_number', 'compliment', 'pep', 'eightball', 'sing', 'dance', 'show_face', 'rps', 'guess_start', 'choose', 'water_add', 'music_next'])
const nudges: Record<string, string> = { volume_up: 'volume_down', volume_down: 'volume_up', brighter: 'dimmer', dimmer: 'brighter' }

/** A few words that carry on from the last command. */
function followUp(t: string, last: LastCommand, now: Date, musicPlaying: boolean): CommandMatch | null {
  const k = last.match.key
  let m: RegExpExecArray | null

  // It asked which event, or when it should be: these few words are the answer.
  if (last.match.asked && /^(?:no|none|neither|nothing|not now|no thanks|cancel that|leave (?:it|them))(?: of (?:them|those))?$/.test(t)) return { key: 'stop' }
  if (last.match.asked && t.split(' ').length <= 10 && !/^(?:stop|cancel|never ?mind|forget it)\b/.test(t)) {
    const { asked, ...before } = last.match
    if (asked === 'when') {
      const when = onlyWhen(t.replace(/^(?:move it |make it |change it )/, ''), now)
      if (when) return { ...before, when }
    } else {
      const said = t.replace(/^(?:the |my |it'?s |i mean(?:t)? )+/, '').replace(/ one$/, '')
      const nth = /^(first|second|last|next)$/.exec(said)
      if (nth) return { ...before, target: nth[1] === 'next' ? 'first' : nth[1] }
      // ("Lunch" is one of the events here, not half past twelve.)
      const from = /^(?:lunch|breakfast|dinner|supper)/.test(said) ? null : parseWhen(/^one (?:at|on|in|tomorrow|today)\b/.test(said) ? said.slice(4) : said, now) ?? onlyWhen(said, now)
      if (!matchCommand(t)) return { ...before, text: (from ? from.rest : said) || before.text, from: from ?? before.from }
    }
  }

  // "Another one", "again", "more".
  if (again.test(t)) {
    if (k === 'game_answer' || k === 'quiz_start') return /^(and )?(again|more|some more|do it again|do that again)$/.test(t) && k !== 'quiz_start' ? null : { key: 'quiz_start' }
    if (repeatable.has(k)) return { ...last.match }
    if (k in nudges && !/next|another/.test(t)) return { key: k }
    if (k === 'music_play' && /next|another/.test(t)) return { key: 'music_next', target: 'next' }
    if (k === 'timer_set' && /another/.test(t)) return null
  }
  if (k in nudges) {
    if (/^(?:a (?:bit|little|touch|tad) more|more than that|even (?:louder|quieter|brighter|dimmer|more)|keep going|bit more|little more|and again|still too (?:quiet|loud|dark|bright))$/.test(t)) return { key: /still too/.test(t) ? (/quiet|dark/.test(t) ? (k.startsWith('volume') ? 'volume_up' : 'brighter') : k.startsWith('volume') ? 'volume_down' : 'dimmer') : k }
    if (/^(?:too much|too far|not that much|back a bit|that'?s too (?:much|far)|less|a bit less|go back)$/.test(t)) return { key: nudges[k]! }
  }

  // "And tomorrow?", "what about the weekend?"
  const day = /^(?:and |so |but )?(?:what about |how about |what'?s it like |and )?(?:for )?(tomorrow|today|the (?:rest of the )?week|this week|the weekend|this weekend|the next few days|later|tonight)$/.exec(t)
  if (day) {
    const tomorrow = day[1] === 'tomorrow'
    const week = /week|few days/.test(day[1]!)
    if (k.startsWith('weather') || k === 'umbrella') {
      if (k === 'umbrella' && !week) return { ...last.match, text: tomorrow ? 'tomorrow' : 'today' }
      return { key: week ? 'weather_week' : tomorrow ? 'weather_tomorrow' : 'weather' }
    }
    if (k.startsWith('agenda') && !week) return { key: tomorrow ? 'agenda_tomorrow' : 'agenda_today' }
    if (k === 'sun' && !week) return { ...last.match, text: tomorrow ? 'tomorrow' : 'today' }
  }
  // "What happens in August?" ... "and in September?"
  if (k === 'dates_in') {
    const span = periodIn(t.replace(/^(?:and |so |but |what about |how about )+/, ''), now)
    if (span) return { key: 'dates_in', dates: { ...span, ...(last.match.dates?.only ? { only: last.match.dates.only } : {}) } }
  }
  if (k === 'sun') {
    m = /^(?:and |what about |how about )(?:the )?(sunrise|sunset|sun ?up|sun ?down|dawn|dusk)$/.exec(t)
    if (m) return { key: 'sun', target: /rise|up|dawn/.test(m[1]!) ? 'rise' : 'set', text: last.match.text ?? 'today' }
  }
  if (k === 'time_in') {
    m = /^(?:and |what about |how about |and what about )(?:in |at )?(.+)$/.exec(t)
    if (m && cityZones[m[1]!]) return { key: 'time_in', target: m[1]! }
  }

  // "Cancel that", "undo that".
  if (/^(?:(?:actually |oh |no |sorry |never ?mind |wait )*(?:cancel|undo|scrap|delete|remove|stop|forget|scratch) (?:that|it|that one|the last one)(?: again)?|undo|take (?:that|it) (?:off|back)(?: again)?|i (?:didn'?t|did not) mean that|(?:that'?s|that is|that was) wrong)$/.test(t)) {
    if (k === 'timer_set') return { key: 'timer_cancel', target: last.match.text || 'next' }
    if (k === 'remind_set') return { key: 'remind_cancel', target: last.match.text || 'next' }
    if (k === 'alarm_set') return { key: 'alarm_cancel', target: 'next' }
    if (k === 'list_add') return { key: 'list_remove', text: last.match.text, list: last.match.list }
    if (k === 'remember') return { key: 'forget', target: '' }
    if (k === 'focus_start') return { key: 'focus_stop' }
    if (k === 'mode_dnd' || k === 'mode_soft' || k === 'mode_visual') return { key: 'mode_normal' }
    if (k === 'mute') return { key: 'unmute' }
    if (k === 'stopwatch_start') return { key: 'stopwatch_stop' }
    if (k === 'countdown_pin') return { key: 'countdown_pin', target: 'off' }
    if (k === 'guard_start') return { key: 'guard_stop' }
    if (k === 'lamp_on') return { key: 'lamp_off' }
    if (k === 'music_play' || k === 'noise_play') return { key: 'music_stop' }
    const back: Record<string, string> = { mute: 'unmute', unmute: 'mute', dim: 'brighten', brighten: 'dim', play: 'music_stop', sleep: 'wake', louder: 'quieter', quieter: 'louder' }
    if (k === 'room_do' && back[last.match.target ?? '']) return { key: 'room_do', target: back[last.match.target!], places: last.match.places }
    if (k === 'music_timer') return { key: 'music_timer', target: 'off' }
    if (k === 'event_add' || k === 'next_event') return { key: 'event_cancel', target: 'that', text: last.match.text }
    if (k === 'event_cancel' || k === 'event_move') return { key: 'event_undo' }
    if (k === 'list_clear' || k === 'list_delete') return { key: 'list_undo' }
  }
  if (/^(?:put|bring) (?:it|that|them) back(?: again)?$/.test(t)) {
    if (k === 'event_cancel' || k === 'event_move') return { key: 'event_undo' }
    if (k === 'list_clear' || k === 'list_delete') return { key: 'list_undo' }
  }

  // "Move it to Friday", "make it an hour later", about the event it just put in, moved or read out.
  if (k === 'event_add' || k === 'event_move' || k === 'next_event') {
    const changed = matchEventChange(t.replace(/^(?:(?:actually|oh|no|sorry|wait|and|then),? )+/, '').replace(/^(?:make|change|set) (?:it|that)\b/, 'move it').replace(/^(\w+) (?:it|that|this)\b/, '$1 the event'), now)
    if (changed?.key === 'event_move' && !changed.from && changed.text === 'event' && (changed.when || changed.seconds)) return { ...changed, text: last.match.text, target: 'that' }
    m = /^(?:make|change|set) (?:it|that) (?:to |for )?(.+?)(?: instead)?$/.exec(t.replace(/^(?:(?:actually|oh|no|sorry|wait),? )+/, '')) ?? /^(?:actually|no|sorry|wait),? (.+?)(?: instead)?$/.exec(t)
    const when = m ? onlyWhen(m[1]!, now) : null
    if (when) return { key: 'event_move', text: last.match.text, when, target: 'that' }
  }

  // "Make it fifteen", "actually, twenty minutes", "no, half past".
  m = /^(?:(?:actually|oh|no|sorry|wait|hmm|well),? )*(?:(?:make|change|set|move) (?:it|that|this)(?: to| for)?|(?:make|change|set|move) (?:it|that) (?:to|for)|i meant|i mean|(?:it )?should be|rather) (.+?)(?: instead)?$/.exec(t) ?? /^(?:actually|no|sorry|wait),? (?:for |at )?(.+?)(?: instead)?$/.exec(t) ?? (k === 'mode_dnd' || k === 'focus_start' || k === 'snooze' ? /^(?:just )?(?:for|until) (.+)$/.exec(t) : null)
  if (m) {
    const said = m[1]!.replace(/^(?:for|at|to) /, '')
    if (k === 'timer_set' || k === 'focus_start' || k === 'mode_dnd' || k === 'snooze') {
      const seconds = parseDuration(said) ?? (numberIn(said) !== null ? numberIn(said)! * 60 : null)
      if (seconds && seconds <= 24 * 3600) return { ...last.match, key: k, seconds, target: k === 'timer_set' ? 'replace' : last.match.target }
    }
    if ((k === 'remind_set' || k === 'alarm_set' || k === 'event_add') && last.match.when) {
      // "Half past" on its own means half past the hour that was said.
      const h = last.match.when.at.getHours()
      const full = /^(half past|quarter past|quarter to)$/.test(said) ? `${said} ${((h + 11) % 12) + 1}${h >= 12 ? ' pm' : ' am'}` : said
      const when = parseWhen(/^(at|in|on|tomorrow|today|tonight|every|next|this)\b/.test(full) ? full : `at ${full}`, now)
      if (when && !when.rest.trim()) return { ...last.match, when: { ...when, rest: last.match.when.rest, repeat: when.repeat || last.match.when.repeat }, target: 'replace' }
    }
    if (k === 'volume_set' || k === 'brightness_set') {
      const n = numberIn(said)
      if (n !== null && n >= 0 && n <= 100) return { key: k, numbers: [n] }
    }
  }

  // "And eggs", "oh and cheese too", "also bread".
  if (k === 'list_add' || k === 'list_new') {
    const list = k === 'list_new' ? `new:${last.match.text}` : last.match.list
    m = /^(?:and |also |then |now )*(?:add|put|write) (.+?)(?: (?:to|on|onto|in) (?:it|that|there|the list|that list))?$/.exec(t)
    if (m && m[1]!.split(' ').length <= 8 && !matchCommand(t)) return { key: 'list_add', text: m[1]!, list }
    m = /^(?:oh |and |also |plus |and also |oh and |as well as )+(?:some |a |an )?(.+?)(?: too| as well| also)?$/.exec(t) ?? /^(.+?) (?:too|as well)$/.exec(t)
    if (m && m[1]!.split(' ').length <= 6 && !matchCommand(m[1]!)) return { key: 'list_add', text: m[1]!, list }
  }
  // "And another one for five", "and one for the rice for twelve minutes".
  if (k === 'timer_set' || k === 'timer_cancel') {
    m = /^(?:and |also |then )?(?:set |start |make )?(?:a |an )?(?:another one|another|a new one|new one|one more|a second one|one)(?: for| of)? (.+)$/.exec(t)
    if (m) {
      const seconds = parseDuration(m[1]!) ?? (numberIn(m[1]!) !== null ? numberIn(m[1]!)! * 60 : null)
      if (seconds && seconds <= 24 * 3600) return { key: 'timer_set', seconds }
    }
  }
  // A sum carries on: "plus ten", "divided by two", "times three".
  if (k === 'sum' && typeof last.result === 'number' && Number.isFinite(last.result)) {
    m = /^(?:and |then |now )?(plus|add|minus|take away|subtract|less|times|multiplied by|multiply (?:that |it )?by|divided by|divide (?:that |it )?by|over) (.+)$/.exec(t)
    const n = m ? numberIn(m[2]!) ?? (/^-?\d+(\.\d+)?$/.test(m[2]!) ? Number(m[2]) : null) : null
    if (m && n !== null) {
      const a = last.result
      const result = /plus|add/.test(m[1]!) ? a + n : /minus|take|subtract|less/.test(m[1]!) ? a - n : /times|multipl/.test(m[1]!) ? a * n : n === 0 ? Infinity : a / n
      return { key: 'sum', result }
    }
    if (/^(?:and )?(?:double|twice) (?:that|it)$/.test(t)) return { key: 'sum', result: last.result * 2 }
    if (/^(?:and )?(?:half|halve) (?:of )?(?:that|it)$/.test(t)) return { key: 'sum', result: last.result / 2 }
  }
  // "For half an hour", right after starting something.
  if (k === 'music_play' || k === 'noise_play' || k === 'music_timer') {
    const { seconds } = takeLength(`play ${t.replace(/^(?:(?:just|only|make it|actually) )+/, '').replace(/^(?!for )/, 'for ')}`)
    if (seconds) return { key: 'music_timer', seconds }
  }
  // While music plays.
  if (musicPlaying || k === 'music_play') {
    if (/^(next|skip|skip it|skip that)$/.test(t)) return { key: 'music_next', target: 'next' }
  }
  return null
}

/** While music plays, "louder" and "quieter" mean the music. */
function forMusic(match: CommandMatch): CommandMatch {
  if (match.key === 'volume_up') return { key: 'music_volume', target: 'up' }
  if (match.key === 'volume_down') return { key: 'music_volume', target: 'down' }
  return match
}

interface One { match: CommandMatch; via: Via }

/** One request: a follow-up, a command as said, a command as it sounded. */
function one(text: string, o: UnderstandOptions, last: LastCommand | null): One | null {
  const now = o.now ?? new Date()
  const names = o.personalityNames ?? []
  const t = normalizeHeard(text, o.robotName, names)
  if (!t) return null
  // `last.at` is a real moment; `now` may be the wall clock of another time zone, hours apart.
  const clock = o.clock ?? now.getTime()
  const music = !!o.musicPlaying || ((last?.match.key === 'music_play' || last?.match.key === 'noise_play') && clock - last.at < 60 * 60_000)
  const fresh = last && Math.abs(clock - last.at) <= FOLLOW_UP_MS ? last : null
  if (fresh?.match.home) {
    const h = followHome(t, fresh.match.home, o.known?.home)
    if (h) return { match: h, via: 'follow-up' }
  }
  if (fresh || music) {
    const f = followUp(t, fresh ?? { match: { key: '' }, at: 0 }, now, music)
    if (f) return { match: f, via: 'follow-up' }
  }
  const direct = matchCommand(text, o.robotName, names, now, o.known)
  if (direct) return { match: music ? forMusic(direct) : direct, via: 'exact' }
  if (t.split(' ').length > 14) return null
  for (const r of respellings(t, text)) {
    const m = matchCommand(r.text, o.robotName, names, now, o.known) ?? (fresh ? followUp(r.text, fresh, now, music) : null)
    if (m) {
      // A respelling may fix the command's own words, never the thing being asked about: "buy a
      // house" must not become a shopping item because "buy" could also have been "bye".
      const named = ['switch', 'time_in', 'show_face', 'show_chest', 'forget', 'remind_cancel', 'timer_cancel'].includes(m.key) ? m.target ?? '' : (m.places ?? []).map((p) => p.name).join(' ') + (m.home ? ` ${m.home.label}` : '')
      const free = new Set(`${m.text ?? ''} ${m.when?.rest ?? ''} ${named}`.toLowerCase().split(/[\s|]+/))
      if ([...r.changed.keys()].some((w) => free.has(w))) continue
      // The words of a reminder or a list item stay the way they were said.
      if (m.text) m.text = restore(m.text, r.changed)
      if (m.when?.rest) m.when.rest = restore(m.when.rest, r.changed)
      return { match: music ? forMusic(m) : m, via: 'respelled' }
    }
  }
  const key = bySound(t) ?? respellings(t, text).map((r) => bySound(r.text)).find(Boolean)
  if (key) return { match: music ? forMusic({ key }) : { key }, via: 'sound' }
  // A list that isn't there yet comes last, so that a misheard "chopping list" is still the shopping list.
  const list = matchUnknownList(t)
  if (list) {
    if (list.text) list.text = recase(list.text, text)
    if (list.list) list.list = recase(list.list, text)
    return { match: list, via: 'exact' }
  }
  return null
}

// --- several requests -----------------------------------------------------------------------------

/** Small talk that gives way when something real was asked in the same breath. */
const social = new Set(['hello', 'thanks', 'praise', 'sorry'])
/** Commands whose own words can hold an "and": the whole sentence is theirs. */
const greedy = new Set(['remember', 'choose', 'birthday_add', 'sum', 'spell', 'convert', 'remind_set', 'event_add', 'event_cancel', 'event_move', 'announce'])

/** The places a sentence could be cut in two: "and", "then", "also", a comma, a full stop. */
function cuts(text: string): number[][] {
  const out: number[][] = []
  const re = /\s*(?:[,;.!?]+\s+(?:and then |and also |and |then |also |plus )?|\s+(?:and then|and also|and|then|also|plus)\s+)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) if (m.index > 0 && m.index + m[0].length < text.length) out.push([m.index, m.index + m[0].length])
  return out
}

/** Splits a sentence into requests that are each a command, if there is such a split. */
function several(text: string, o: UnderstandOptions): One[] | null {
  const places = cuts(text)
  if (!places.length || places.length > 6) return null
  const cache = new Map<string, One | null>()
  const part = (from: number, to: number, last: LastCommand | null): One | null => {
    const piece = text.slice(from, to).trim()
    // What a piece means can lean on the one before ("...and a new one for five minutes").
    const id = `${from}:${to}:${last?.match.key ?? ''}`
    if (!cache.has(id)) cache.set(id, piece.split(/\s+/).length > 0 && /\w/.test(piece) ? one(piece, { ...o, last }, last) : null)
    return cache.get(id)!
  }
  const now = o.clock ?? (o.now ?? new Date()).getTime()
  // Fewest pieces first: try one cut, then two, then three.
  const search = (from: number, start: number, left: number, last: LastCommand | null): One[] | null => {
    const whole = part(from, text.length, last)
    if (left === 0) return whole ? [whole] : null
    for (let i = start; i < places.length; i++) {
      const [end, next] = places[i]!
      const head = part(from, end!, last)
      if (!head) continue
      // "Remember that Tom and Jerry are the cats": the first half would swallow the rest anyway.
      if (greedy.has(head.match.key)) continue
      const tail = search(next!, i + 1, left - 1, { match: head.match, at: now })
      if (tail) return [head, ...tail]
    }
    return null
  }
  for (let pieces = 1; pieces <= Math.min(3, places.length); pieces++) {
    const found = search(0, 0, pieces, null)
    if (found) return found
  }
  return null
}

/**
 * What somebody asked for: one built-in command, several, or null when it is something to talk
 * about (the AI's job).
 */
export function understand(heard: string, o: UnderstandOptions = {}): Understood | null {
  const text = fixName(applyCorrections(heard.trim(), o.corrections), o.robotName ?? '')
  const whole = one(text, o, o.last ?? null)
  // A sentence a command takes whole and exactly is that command, unless it swallowed a second request.
  if (!whole || !greedy.has(whole.match.key)) {
    const parts = several(text, o)
    if (parts && parts.length > 1 && (!whole || whole.via !== 'follow-up')) {
      const real = parts.filter((p) => !social.has(p.match.key))
      const keep = real.length ? real : parts.slice(-1)
      const via = keep.find((p) => p.via !== 'exact')?.via ?? 'exact'
      return { matches: keep.map((p) => p.match), via, text }
    }
  }
  if (!whole) {
    const nowhere = unknownDevice(text, o.robotName ?? '', o.personalityNames ?? [], o.known?.home)
    if (nowhere) return { matches: [nowhere], via: 'exact', text }
  }
  return whole ? { matches: [whole.match], via: whole.via, text } : null
}
