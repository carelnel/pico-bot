// Understanding times people say: "in ten minutes", "at half past three", "tomorrow morning",
// "every weekday at 8". Used for reminders, alarms and "add it to my calendar".
//
// Everything here works on wall-clock dates: `now` is a Date whose local fields read the robot's own
// time (zonedDate in shared/clock.ts), and so is the answer. The server turns it back into a real
// moment when it saves it.
import { ordinal, parseDuration, spokenTime } from './commands'

export type Repeat = '' | 'daily' | 'weekdays' | 'weekends' | 'weekly'

export interface SpokenWhen {
  at: Date
  repeat: Repeat
  /** What is left of the sentence once the time is taken out: "call mum". */
  rest: string
  /** True when a day was named but no time, so 9 in the morning was assumed. */
  assumedTime: boolean
  /** Set when it was said as a delay ("in ten minutes"): how many seconds. */
  inSeconds?: number
  /** A day was named, not only a time: "tomorrow at three" and "on Friday", but not "at three". */
  dayNamed?: boolean
  /** A time on the clock that could be morning or evening ("at three"), so half a day was guessed. */
  vague?: boolean
}

const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const hourWords: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }
const minuteWords: Record<string, number> = {
  'oh five': 5, five: 5, ten: 10, fifteen: 15, twenty: 20, 'twenty five': 25, thirty: 30, 'thirty five': 35, forty: 40, 'forty five': 45, fifty: 50, 'fifty five': 55,
}
const partHours: Record<string, [number, number]> = {
  morning: [9, 0], lunchtime: [12, 30], lunch: [12, 30], noon: [12, 0], midday: [12, 0], afternoon: [14, 0], evening: [18, 0], tonight: [20, 0], night: [20, 0], midnight: [0, 0], bedtime: [22, 0],
}

const H = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)'
const AMPM = '(a m|p m|am|pm|in the morning|in the afternoon|in the evening|at night|tonight|o\'?clock)'
const hour = (s: string) => (s in hourWords ? hourWords[s]! : Number(s))

interface Clock { h: number; m: number; ampm?: 'am' | 'pm'; exact: boolean }

function suffix(s: string | undefined): 'am' | 'pm' | undefined {
  if (!s) return undefined
  if (/^a ?m$|morning/.test(s)) return 'am'
  if (/^p ?m$|afternoon|evening|night/.test(s)) return 'pm'
  return undefined
}

/** A clock time in the text ("at 3 30 pm", "half past three", "15 30"), and the text without it. */
function takeClock(text: string): { clock: Clock; rest: string } | null {
  const tries: [RegExp, (m: RegExpExecArray) => Clock | null][] = [
    // "half past three", "quarter to four", "twenty past 3", "ten to nine"
    [new RegExp(`\\b(?:at |by |around |about )?(half|a quarter|quarter|five|ten|twenty|twenty five|\\d{1,2})(?: minutes)? (past|to|after|before) ${H}(?: ${AMPM})?\\b`), (m) => {
      const mins = m[1] === 'half' ? 30 : /quarter/.test(m[1]!) ? 15 : (minuteWords[m[1]!] ?? Number(m[1]))
      let h = hour(m[3]!)
      if (!Number.isFinite(mins) || mins > 59 || h > 12 || h < 1) return null
      const before = m[2] === 'to' || m[2] === 'before'
      if (before) h = h === 1 ? 12 : h - 1
      return { h, m: before ? 60 - mins : mins, ampm: suffix(m[4]), exact: false }
    }],
    // "at 3 30 pm", "at 15 30", "at three thirty", "at 3pm", "at seven", "at 7 o'clock"
    [new RegExp(`\\b(?:at|by|around|about|for) ${H}(?:(?: |\\.)(\\d{2}|oh five|fifteen|twenty five|twenty|thirty five|thirty|forty five|forty|fifty five|fifty|ten|five))? ?${AMPM}?(?= |$)`), (m) => {
      const h = hour(m[1]!)
      const mins = m[2] === undefined ? 0 : (minuteWords[m[2]] ?? Number(m[2]))
      if (h > 23 || mins > 59) return null
      return { h, m: mins, ampm: suffix(m[3]), exact: h > 12 || (m[2] !== undefined && /^\d{2}$/.test(m[2]) && h === 0) }
    }],
    // No "at": "3 pm", "7 30 am", "9 a m"
    [new RegExp(`\\b${H}(?: (\\d{2}))? ?(a m|p m|am|pm)(?= |$)`), (m) => {
      const h = hour(m[1]!)
      const mins = m[2] === undefined ? 0 : Number(m[2])
      if (h > 12 || h < 1 || mins > 59) return null
      return { h, m: mins, ampm: suffix(m[3]), exact: false }
    }],
  ]
  for (const [re, read] of tries) {
    const m = re.exec(text)
    if (!m) continue
    const clock = read(m)
    if (clock) return { clock, rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}` }
  }
  return null
}

/**
 * The time in a sentence, if it has one. `text` should be lowercase without punctuation
 * (normalizeHeard does that).
 */
export function parseWhen(text: string, now: Date): SpokenWhen | null {
  // Typed with a colon ("7:15 every weekday"), it is a time, "at" or not; "05:30" is always the morning.
  const typed = text.toLowerCase().replace(/(?:\b(?:at|by|around|about) )?\b(\d{1,2}):([0-5]\d)\b(?!:)(?!\s*[ap]\.? ?m\b)/g, (_, h: string, m: string) => ` at ${h} ${m}${/^0[1-9]$/.test(h) ? ' am' : ''} `).replace(/(\d):([0-5]\d)/g, '$1 $2')
  let t = ` ${typed.replace(/[,]/g, ' ').replace(/\s+/g, ' ').trim()} `
  let repeat: Repeat = ''
  let weekday: number | null = null
  let dayOffset: number | null = null
  let part: [number, number] | null = null
  let pmHint = false
  const cut = (re: RegExp, then: (m: RegExpExecArray) => void) => {
    const m = re.exec(t)
    if (!m) return false
    then(m)
    t = `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`
    return true
  }

  // "in ten minutes", "in an hour and a half", "in 2 days", "in a week"
  const rel = /\bin ((?:[\w.-]+ ){1,4}?(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)(?: and a half| and (?:[\w-]+ ){1,2}(?:minutes?|seconds?))?|half an hour|a quarter of an hour|a (?:moment|bit|little while|while)|(?:a|an|one|two|three|four|five|six|\d+) (?:days?|weeks?))(?= |$)/.exec(t)
  if (rel) {
    const what = rel[1]!
    let seconds = parseDuration(what)
    const days = /^(a|an|one|two|three|four|five|six|\d+) (day|week)s?$/.exec(what)
    if (days) {
      const n = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }[days[1]!] ?? Number(days[1])
      seconds = n * (days[2] === 'week' ? 7 : 1) * 86400
    }
    if (/^a (moment|bit|little while|while)$/.test(what)) seconds = what.includes('while') ? 1200 : 300
    if (seconds) {
      const rest = `${t.slice(0, rel.index)} ${t.slice(rel.index + rel[0].length)}`
      return { at: new Date(now.getTime() + seconds * 1000), repeat: '', rest: tidy(rest), assumedTime: false, inSeconds: seconds }
    }
  }

  // How often.
  cut(/\b(?:every|each) (?:single )?week ?day\b|\bon week ?days\b|\bevery working day\b/, () => (repeat = 'weekdays'))
  cut(/\b(?:every|each) weekend\b|\bon weekends\b/, () => (repeat = 'weekends'))
  cut(new RegExp(`\\b(?:every|each) (${dayNames.join('|')})s?\\b|\\bon (${dayNames.join('|')})s\\b`), (m) => {
    repeat = 'weekly'
    weekday = dayNames.indexOf((m[1] ?? m[2])!)
  })
  cut(/\b(?:every|each) (morning|afternoon|evening|night)\b/, (m) => {
    repeat = 'daily'
    part = m[1] === 'morning' ? [8, 0] : partHours[m[1]!]!
    pmHint = m[1] !== 'morning'
  })
  cut(/\b(?:every|each) ?day\b|\bdaily\b/, () => (repeat = 'daily'))

  // Which day.
  cut(/\bthe day after tomorrow\b/, () => (dayOffset = 2))
  cut(/\btomorrow\b/, () => (dayOffset = 1))
  cut(/\btoday\b/, () => (dayOffset = 0))
  cut(new RegExp(`\\b(?:on |this |next |coming )?(${dayNames.join('|')})\\b`), (m) => (weekday ??= dayNames.indexOf(m[1]!)))

  // What time.
  const clocked = takeClock(t)
  const clock = clocked?.clock ?? null
  if (clocked) t = clocked.rest
  // "lunch with Sam at one" is a lunch, not a time: lunch, night and bedtime only count with "at" or
  // "by" in front. "Tomorrow morning" and "tonight" need nothing.
  const partOfDay = (m: RegExpExecArray) => {
    part = partHours[m[1]!]!
    pmHint = ['afternoon', 'evening', 'tonight', 'night', 'bedtime'].includes(m[1]!)
    if (m[1] === 'tonight' && dayOffset === null) dayOffset = 0
  }
  if (!cut(/\b(?:this |in the |at |around |by )(morning|lunchtime|lunch|noon|midday|afternoon|evening|night|midnight|bedtime)\b/, partOfDay)) {
    cut(/\b(morning|lunchtime|noon|midday|afternoon|evening|tonight|midnight)\b/, partOfDay)
  }

  if (!clock && !part && dayOffset === null && weekday === null && !repeat) return null

  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0, 0)
  let assumedTime = false
  let vague = false
  const dayNamed = dayOffset !== null || weekday !== null
  if (clock) {
    let h = clock.h
    const ampm = clock.ampm ?? (pmHint ? 'pm' : undefined)
    if (ampm === 'pm' && h < 12) h += 12
    else if (ampm === 'am' && h === 12) h = 0
    else if (!ampm && !clock.exact && h <= 12) {
      vague = true
      if ((dayNamed && dayOffset !== 0) || repeat) {
        // "tomorrow at 3" is the afternoon; "tomorrow at 8" the morning. ("Today at 8" is whichever 8 is still to come.)
        if (h >= 1 && h <= 6) h += 12
      } else {
        // "at 3", said at ten in the morning, is 3 this afternoon: whichever comes next.
        const am = h % 12
        const mins = (x: number) => x * 60 + clock!.m
        const nowMins = now.getHours() * 60 + now.getMinutes()
        h = mins(am) > nowMins ? am : mins(am + 12) > nowMins ? am + 12 : am >= 1 && am <= 6 ? am + 12 : am
      }
    }
    at.setHours(h, clock.m)
  } else if (part) {
    at.setHours(part[0], part[1])
  } else {
    assumedTime = true
  }

  if (dayOffset !== null) at.setDate(at.getDate() + dayOffset)
  else if (weekday !== null) {
    let ahead = (weekday - at.getDay() + 7) % 7
    if (ahead === 0 && at.getTime() <= now.getTime()) ahead = 7
    at.setDate(at.getDate() + ahead)
  }
  // Already gone by today: the next time it comes round.
  if (at.getTime() <= now.getTime() && (dayOffset === null || dayOffset === 0) && weekday === null) at.setDate(at.getDate() + 1)
  if (repeat) at.setTime(nextRepeat(at, repeat, now).getTime())
  return { at, repeat, rest: tidy(t), assumedTime, dayNamed, vague }
}

function tidy(rest: string): string {
  return rest
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:and |then |that |to |about |for |on |at )+/, '')
    .replace(/ (?:at|on|in|by|for|and|every|each)$/, '')
    .trim()
}

const repeatDays: Record<Exclude<Repeat, '' | 'weekly'>, number[]> = { daily: [0, 1, 2, 3, 4, 5, 6], weekdays: [1, 2, 3, 4, 5], weekends: [0, 6] }

/** The next time a repeating reminder is due, after `after` (or at `at` itself when that still fits). */
export function nextRepeat(at: Date, repeat: Repeat, after: Date): Date {
  const next = new Date(at)
  if (!repeat) return next
  for (let i = 0; i < 400; i++) {
    const fits = repeat === 'weekly' ? true : repeatDays[repeat].includes(next.getDay())
    if (fits && next.getTime() > after.getTime()) return next
    next.setDate(next.getDate() + (repeat === 'weekly' ? 7 : 1))
  }
  return next
}

/** "at twenty past three", "tomorrow at nine", "on Friday at half past two": how the robot says a time back. */
export function spokenWhen(at: Date, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((day(at) - day(now)) / 86400_000)
  const time = spokenTime(at)
  const h = at.getHours()
  const part = /midday|midnight/.test(time) ? '' : h < 12 ? ' in the morning' : h < 18 ? ' in the afternoon' : days === 0 ? ' tonight' : ' in the evening'
  const clock = `${time}${at.getMinutes() % 5 === 0 || part === '' ? part : ''}`
  if (days === 0) return `at ${clock}`
  if (days === 1) return `tomorrow at ${clock.replace(' tonight', ' in the evening')}`
  if (days > 1 && days < 7) return `on ${dayNames[at.getDay()]!.replace(/^./, (c) => c.toUpperCase())} at ${clock}`
  return `on ${dayNames[at.getDay()]!.replace(/^./, (c) => c.toUpperCase())} the ${ordinal(at.getDate())} at ${clock}`
}

export const repeatWords: Record<Repeat, string> = { '': '', daily: 'every day', weekdays: 'every weekday', weekends: 'at weekends', weekly: 'every week' }
