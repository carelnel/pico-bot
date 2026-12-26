// Changing the calendar by voice: "cancel lunch with Sam", "move the dentist to Friday at ten",
// "push my three o'clock back half an hour". This file works out which event is meant and when it
// should be instead; server/utils/calendar.ts makes the change.
//
// Like shared/when.ts, everything here works on wall-clock dates.
import type { CommandMatch } from './commands'
import { dayOf, parseDuration } from './commands'
import type { SpokenWhen } from './when'
import { parseWhen } from './when'

/** What an event has to have for this file to pick it out. */
export interface EventLike {
  title: string
  /** Wall-clock. */
  start: Date
  end: Date
  allDay: boolean
}

const kinds = 'events?|appointments?|meetings?|bookings?'
/** Words that make a sentence about the calendar, without naming a calendar. */
const eventish = new RegExp(`\\b(?:${kinds}|lunch|dinner|supper|breakfast|brunch|coffee with|drinks with|braai|party|class|lesson|session|interview|call with|visit|dentist|doctor|haircut|stand-?up|catch-?up|check-?up|one on one)\\b`)
const generic = new RegExp(`^(?:${kinds}|things?|one|next|first|last|the|my|our|a|an|that|this|with|for|at|on|of|to|and|in)$`)
/** Things with their own commands, or that aren't in a calendar at all. */
const notEvents = /\b(?:timers?|alarms?|reminders?|lists?|music|song|radio|playlist|focus|pomodoro|break|count ?down|stop ?watch|do not disturb|mute|volume|brightness|notes?|subscription|order|arms?|face|eyes|update|everything|all)\b/

const NUMBER = '(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|a couple of|(?:twenty|thirty|forty|fifty)(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?|\\d+)'
const LENGTH = `(half an hour|a quarter of an hour|${NUMBER} (?:minutes?|mins?|hours?|days?|weeks?)(?: and a half)?)`

/** The words of a title or a sentence that say something: "lunch", "sam". */
const telling = (text: string): string[] => text.toLowerCase().replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w && !generic.test(w))

/** Every telling word that was said is in this title. */
function named(said: string, title: string): boolean {
  const words = telling(said)
  const has = title.toLowerCase().split(/[^\p{L}\p{N}]+/u)
  return words.length > 0 && words.every((w) => has.some((h) => h === w || (w.length >= 4 && h.length >= 4 && (h.startsWith(w) || w.startsWith(h)))))
}

/** "in 2 days", "a week", "half an hour" in minutes. */
function minutesOf(said: string): number | null {
  const long = new RegExp(`^(${NUMBER}) (day|week)s?$`).exec(said)
  if (long) {
    const seconds = parseDuration(`${long[1]} hours`)
    return seconds ? (seconds / 3600) * 1440 * (long[2] === 'week' ? 7 : 1) : null
  }
  const seconds = parseDuration(said)
  return seconds ? Math.round(seconds / 60) : null
}

/** A sentence that is a day, a time or both and nothing else: "friday at ten", "three", "the 5th of march at noon". */
export function onlyWhen(said: string, now: Date): SpokenWhen | null {
  const t = said.trim().replace(/^(?:be |to |for )+/, '').replace(/ instead$/, '')
  if (!t) return null
  const lead = /^(?:at|on|in|tomorrow|today|tonight|this|next|every|by)\b/.test(t)
  for (const attempt of lead ? [t] : [`at ${t}`, t, `on ${t}`]) {
    const when = parseWhen(attempt, now)
    if (when && !when.rest && !when.repeat) return when
  }
  // "The 5th of March", with or without a time.
  const dated = /^(?:on )?(.+?)(?: (at .+|in the .+))?$/.exec(t)
  const day = dated ? dayOf(dated[1]!, now, true) : null
  if (!day) return null
  const clock = dated![2] ? parseWhen(`tomorrow ${dated![2]}`, now) : null
  if (dated![2] && (!clock || clock.rest)) return null
  const at = new Date(day.at)
  if (clock) at.setHours(clock.at.getHours(), clock.at.getMinutes())
  else at.setHours(9, 0)
  return { at, repeat: '', rest: '', assumedTime: !clock, dayNamed: true, vague: clock?.vague }
}

/** Which event somebody means: its words, and the day or time it is on now. */
function describe(said: string, now: Date): { text: string; from?: SpokenWhen } {
  const t = said
    .replace(/\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)'?s\b/g, '$1')
    .replace(/^(?:my |the |our |that )?((?:half past |quarter (?:past|to) )?(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: thirty| fifteen| forty five| \d\d)?) o'?clock\b/, 'at $1')
    .replace(/\bfrom (?=\d|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|quarter)/, 'at ')
    .replace(/\bfrom (?=monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow)/, 'on ')
  const when = parseWhen(t, now)
  const from = when && !when.repeat && when.inSeconds === undefined ? when : undefined
  return { text: (from ? from.rest : t).replace(/^(?:my |the |our |that |a |an )+/, '').replace(/ (?:that is|that'?s|which is)$/, '').trim(), from }
}

const inCalendar = / (?:from|off|out of|in|on) (?:of )?(?:my |the |our )?(?:calendar|diary|schedule|agenda)\b/

/**
 * "Cancel …" and "move …" for something in the calendar, or null when it is about something else.
 * `titles` are the events that are known, so that "cancel padel" works without saying "calendar".
 */
export function matchEventChange(t: string, now: Date, titles: string[] = []): CommandMatch | null {
  if (/^(?:undo|reverse|take back) (?:the |that |my )?(?:last )?(?:calendar|diary) change$|^put (?:the|that|my) (?:event|appointment|meeting) back(?: in(?: the calendar)?)?$/.test(t)) return { key: 'event_undo' }

  let m = /^(cancel|call off|delete|remove|scrap|drop|scratch|get rid of|take|clear) (.+)$/.exec(t)
  if (m) {
    const verb = m[1]!
    const calendar = inCalendar.test(m[2]!)
    const said = m[2]!.replace(inCalendar, '')
    if (notEvents.test(said) || /^(?:that|it|this|me|you|us)$/.test(said)) return null
    const d = describe(said, now)
    const next = /^next\b/.test(d.text)
    const sure = calendar || titles.some((x) => named(d.text, x)) || new RegExp(`\\b(?:${kinds})\\b`).test(d.text) || (/^(?:cancel|call off|scrap)$/.test(verb) && (eventish.test(d.text) || (d.from !== undefined && !d.from.assumedTime) || (d.from !== undefined && telling(d.text).length > 0)))
    if (!sure || ((verb === 'take' || verb === 'clear') && !calendar)) return null
    if (!d.text && !d.from) return null
    return { key: 'event_cancel', text: d.text, from: d.from, target: next ? 'next' : undefined }
  }

  m = /^(move|reschedule|shift|push|change|bring|pull|bump|postpone|delay|put|make|rebook)(?: the (?:time|day|date) (?:of|for))? (.+)$/.exec(t)
  if (!m) return null
  const verb = m[1]!
  const calendar = inCalendar.test(m[2]!)
  const said = m[2]!.replace(inCalendar, '').replace(/ instead$/, '')
  if (notEvents.test(said)) return null
  const about = (what: string): CommandMatch | null => {
    const d = describe(what, now)
    if (/^(?:it|that|this|me|you|us|them|him|her)?$/.test(d.text) && !d.from) return null
    const sure = calendar || eventish.test(d.text) || titles.some((x) => named(d.text, x)) || (d.from !== undefined && !d.from.assumedTime) || /^(?:reschedule|postpone|rebook)$/.test(verb)
    return sure ? { key: 'event_move', text: d.text, from: d.from, target: /^next\b/.test(d.text) ? 'next' : undefined } : null
  }

  // By how much: "push lunch back half an hour", "an hour later", "bring it forward by ten minutes".
  const by = new RegExp(`^(.+?)(?: (back|forwards?|up|out|ahead))?(?: (by))? ${LENGTH}(?: (later|earlier|back|forwards?|ahead))?$`).exec(said)
  const amount = Boolean(by) && (verb === 'put' ? by![2] === 'back' : verb === 'make' ? Boolean(by![5]) : Boolean(by![2] || by![3] || by![5]) || /^(?:postpone|delay)$/.test(verb))
  if (amount) {
    const minutes = minutesOf(by![4]!)
    const sooner = /earlier|forward|ahead|up/.test(`${by![2] ?? ''} ${by![5] ?? ''}`) || (!by![2] && !by![5] && /^(?:bring|pull)$/.test(verb))
    const match = minutes ? about(by![1]!) : null
    if (match) return { ...match, seconds: minutes! * 60 * (sooner ? -1 : 1) }
  }

  // To when: the first place the sentence can be cut so that the rest is a time and nothing else.
  for (const word of [...said.matchAll(/ (?:to|until|till|for|at|on|tomorrow|today)\b/g)]) {
    const link = word[0].trim()
    if ((link === 'at' || link === 'on') && verb !== 'make') continue
    if (link === 'for' && !/^(?:reschedule|rebook|move|change)$/.test(verb)) continue
    if ((link === 'tomorrow' || link === 'today') && !/^(?:make|move)$/.test(verb)) continue
    const when = onlyWhen(/^(?:to|until|till|for)$/.test(link) ? said.slice(word.index + word[0].length) : said.slice(word.index), now)
    if (!when) continue
    if (verb === 'put' || (verb === 'make' && !/ instead$/.test(m[2]!) && !titles.some((x) => named(said.slice(0, word.index), x)))) return null
    const match = about(said.slice(0, word.index))
    return match ? { ...match, when } : null
  }
  // "Reschedule the dentist": it asks when.
  if (/^(?:reschedule|postpone|rebook|move)$/.test(verb)) {
    const match = about(said)
    if (match && (verb !== 'move' || calendar || new RegExp(`\\b(?:${kinds})\\b`).test(match.text!) || titles.some((x) => named(match.text!, x)))) return match
  }
  return null
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** The events somebody can mean, soonest first. None when nothing fits. */
export function pickEvents<T extends EventLike>(events: T[], want: { text?: string; from?: SpokenWhen; target?: string }, now: Date): T[] {
  let list = events.filter((e) => e.end.getTime() > now.getTime()).sort((a, b) => a.start.getTime() - b.start.getTime())
  const from = want.from
  if (from) {
    if (from.dayNamed || from.assumedTime) list = list.filter((e) => dayStart(e.start) <= dayStart(from.at) && e.end.getTime() > dayStart(from.at))
    if (!from.assumedTime) {
      const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes()
      const timed = list.filter((e) => !e.allDay && (minutes(e.start) === minutes(from.at) || (from.vague && minutes(e.start) % 720 === minutes(from.at) % 720)))
      // "Cancel Friday morning's dentist": a part of the day, not a time on the clock.
      list = timed.length || !want.text ? timed : list
    }
  }
  const said = want.text ?? ''
  if (telling(said).length) {
    const hit = list.filter((e) => named(said, e.title))
    // "The dentist appointment" in a calendar that says "Dr Naidoo, dentist": the words that count are enough.
    if (hit.length) list = hit
    else {
      const words = telling(said).filter((w) => w.length > 2)
      const score = (e: T) => words.filter((w) => named(w, e.title)).length
      const best = Math.max(0, ...list.map(score))
      list = best > 0 && best >= words.length / 2 ? list.filter((e) => score(e) === best) : []
    }
  } else {
    // Only "my meeting": one that is called a meeting, if there is one.
    const kind = new RegExp(`\\b(${kinds})\\b`).exec(said)?.[1]?.replace(/s$/, '')
    const called = kind && kind !== 'event' ? list.filter((e) => e.title.toLowerCase().includes(kind)) : []
    if (called.length) list = called
    if (want.target === 'next' || (!from && kind)) list = list.filter((e) => !e.allDay || !list.some((x) => !x.allDay)).slice(0, want.target === 'next' ? 1 : undefined)
  }
  if (want.target === 'next' || want.target === 'first') return list.slice(0, 1)
  if (want.target === 'second') return list.slice(1, 2)
  if (want.target === 'last') return list.slice(-1)
  // The same thing on several days is a series: the next one is meant.
  if (list.length > 1 && list.every((e) => e.title.toLowerCase() === list[0]!.title.toLowerCase()) && !from) return list.slice(0, 1)
  return list
}

/**
 * When an event will be. Only a time keeps its day, only a day keeps its time, and a clock time
 * without "am" or "pm" is the one nearest to when it was.
 */
export function movedTo(e: EventLike, change: { when?: SpokenWhen; seconds?: number }): { start: Date; end: Date; allDay: boolean } {
  const length = e.end.getTime() - e.start.getTime()
  if (change.seconds !== undefined) {
    // Whole days on an all-day event, and nothing smaller.
    const minutes = e.allDay ? Math.sign(change.seconds) * Math.max(1, Math.round(Math.abs(change.seconds) / 86400)) * 1440 : change.seconds / 60
    const start = new Date(e.start)
    start.setMinutes(start.getMinutes() + minutes)
    const end = new Date(e.end)
    end.setMinutes(end.getMinutes() + minutes)
    return { start, end, allDay: e.allDay }
  }
  const { when } = change
  if (!when) return { start: e.start, end: e.end, allDay: e.allDay }
  const day = when.dayNamed || when.inSeconds !== undefined ? when.at : e.start
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate())
  if (when.assumedTime) {
    if (!e.allDay) start.setHours(e.start.getHours(), e.start.getMinutes())
    const end = new Date(start)
    if (e.allDay) end.setDate(end.getDate() + Math.max(1, Math.round(length / 86400_000)))
    else end.setTime(start.getTime() + length)
    return { start, end, allDay: e.allDay }
  }
  let hour = when.at.getHours()
  if (when.vague && !e.allDay) {
    const was = e.start.getHours() + e.start.getMinutes() / 60
    const far = (h: number) => Math.abs(h + when.at.getMinutes() / 60 - was) + (h < 6 ? 12 : 0)
    const options = [hour % 12, (hour % 12) + 12]
    hour = far(options[0]!) < far(options[1]!) ? options[0]! : options[1]!
  }
  start.setHours(hour, when.at.getMinutes())
  return { start, end: new Date(start.getTime() + (e.allDay ? 3600_000 : length)), allDay: false }
}
