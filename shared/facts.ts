// What a fact in the robot's memory is about, and the date in it. "Anna's birthday is on the 14th of
// August" belongs with the special dates, comes back every year, and is worth a reminder; "started
// working on the 3rd of August 2018" is history. All of it is plain rules, so it also works on facts
// kept with the AI switched off, and on the ones from before memory had categories.
import { nextDate, numberWords, ordinal } from './commands'

// --- categories -----------------------------------------------------------------------------------

export const topics = [
  { key: 'people', label: 'People & pets', about: 'who somebody is: family, friends, a pet, their names and what they are like' },
  { key: 'dates', label: 'Special dates', about: 'a day that comes back every year: a birthday, an anniversary' },
  { key: 'events', label: 'Plans & events', about: 'something that is going to happen or has happened: a trip, an appointment, a move' },
  { key: 'likes', label: 'Likes & dislikes', about: 'tastes and preferences: favourite things, food, music, how they want something done' },
  { key: 'work', label: 'Work', about: 'their job, colleagues, projects, studies' },
  { key: 'home', label: 'Home & things', about: 'the house, the car, where things are kept' },
  { key: 'other', label: 'Good to know', about: 'anything else' },
] as const
export type Topic = (typeof topics)[number]['key']
export const topicKeys = topics.map((t) => t.key) as [Topic, ...Topic[]]
export const isTopic = (value: unknown): value is Topic => topicKeys.includes(value as Topic)

const people = /\b(mother|mom|mum|mama|father|dad|papa|parents?|sisters?|brothers?|siblings?|wife|husband|spouse|partner|fianc[eé]e?|girlfriend|boyfriend|sons?|daughters?|child|children|kids?|baby|friends?|aunts?|uncles?|cousins?|grand\w+|gran|granny|nieces?|nephews?|neighbou?rs?|in-laws?|dogs?|cats?|puppy|kitten|pets?|parrot|hamster)\b/i
const likes = /\b(likes?|loves?|hates?|prefers?|preferred|favou?rites?|enjoys?|dislikes?|can(?:'|no)t stand|allergic|fan of|into|rather|vegetarian|vegan|(?:doesn't|don't|never) (?:like|eats?|drinks?)|takes? (?:his|her|their|my) (?:coffee|tea))\b/i
const work = /\b(work(?:s|ing|ed)?|jobs?|office|boss|manager|colleagues?|co-?workers?|company|career|clients?|customers?|projects?|salary|employe[re]s?|employed|business|stud(?:y|ies|ying)|university|college|school|degree)\b/i
const plans = /\b(going to|plans?|planning|trips?|holidays?|vacation|moving|moved|wedding|appointment|interview|concert|party|flight|visit(?:s|ing|ed)?|will)\b/i
const home = /\b(house|home|kitchen|garden|garage|bedroom|bathroom|keys?|wi-?fi|car|bike|bins?|fridge|flat|apartment|address|lives?|alarm|geyser|pool|drawer|cupboard|shed)\b/i

/** Which category a fact belongs in, going by its words. */
export function topicOf(text: string, date: FactDate | null = dateIn(text)): Topic {
  if (date?.repeat === 'yearly') return 'dates'
  if (date?.repeat === 'once') return 'events'
  if (people.test(text)) return 'people'
  if (likes.test(text)) return 'likes'
  if (work.test(text)) return 'work'
  if (date || plans.test(text)) return 'events'
  return home.test(text) ? 'home' : 'other'
}

/** The category a question is about ("what do you know about my family?"), if it names one. */
export function topicAsked(said: string): Topic | null {
  const t = said.toLowerCase()
  if (/\b(birthdays?|anniversar(?:y|ies)|special dates?|important dates?)\b/.test(t)) return 'dates'
  if (/\b(family|people|friends|pets)\b/.test(t)) return 'people'
  if (/\b(likes|dislikes|preferences?|tastes?|favou?rites?|i (?:do )?(?:like|love|hate|prefer))\b/.test(t)) return 'likes'
  if (/\b(work|job|career|office)\b/.test(t)) return 'work'
  if (/\b(plans|events|appointments)\b/.test(t)) return 'events'
  return /\b(house|home)\b/.test(t) ? 'home' : null
}

// --- the date in a fact ---------------------------------------------------------------------------

export interface FactDate {
  /** 1 to 12. */
  month: number
  /** Null when only a month was said ("in August"). */
  day: number | null
  year: number | null
  /** yearly: comes back every year. once: a day still to come when it was said. past: it has been. */
  repeat: 'yearly' | 'once' | 'past'
}
/** Where in the text the date stands, for showing it. */
export interface FoundDate extends FactDate { from: number; to: number }

const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
export const monthLabel = (month: number): string => months[month - 1]!.replace(/^./, (c) => c.toUpperCase())
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
// (Written out: commands.ts uses this file too, so nothing of its own can be called while loading.)
const dayWords = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth',
  'twenty-first', 'twenty-second', 'twenty-third', 'twenty-fourth', 'fourteenth', 'twenty-sixth', 'twenty-seventh', 'twenty-eighth', 'twenty-ninth', 'thirtieth', 'thirty-first']
const M = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\b(?:\\.(?= ?\\d))?'
const D = `(\\d{1,2}(?!\\d)(?:st|nd|rd|th)?|${[...dayWords].sort((a, b) => b.length - a.length).map((w) => w.replace('-', '[ -]')).join('|')})`
const Y = '(?:,? (?:of |in )?((?:19|20)\\d\\d)\\b)?'

const monthOf = (word: string): number => months.findIndex((m) => m.slice(0, 3) === word.toLowerCase().slice(0, 3)) + 1
const dayOf = (word: string): number => (/^\d/.test(word) ? Number.parseInt(word, 10) : dayWords.indexOf(word.toLowerCase().replace(' ', '-')) + 1)
export const daysIn = (month: number, year: number | null): number => new Date(year ?? 2024, month, 0).getDate()
const midnight = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** The bare date in a text. `on` is the day it was written, for "tomorrow" and "on Friday". */
function find(text: string, on: Date): { month: number; day: number | null; year: number | null; from: number; to: number; relative?: boolean } | null {
  const at = (m: RegExpExecArray, month: number, day: number | null, year: string | undefined) => {
    const y = year ? Number(year) : null
    if (month < 1 || month > 12 || (day !== null && (day < 1 || day > daysIn(month, y)))) return null
    return { month, day, year: y, from: m.index, to: m.index + m[0].length }
  }
  const tries: [RegExp, (m: RegExpExecArray) => ReturnType<typeof at>][] = [
    [new RegExp(`\\b(?:the )?${D}(?: day)?(?: of)? ${M}${Y}`, 'i'), (m) => at(m, monthOf(m[2]!), dayOf(m[1]!), m[3])],
    [new RegExp(`\\b${M} (?:the )?${D}${Y}(?! (?:times|days|weeks|hours|minutes|people|miles|km)\\b)`, 'i'), (m) => at(m, monthOf(m[1]!), dayOf(m[2]!), m[3])],
    [/\b((?:19|20)\d\d)-(\d\d)-(\d\d)\b/, (m) => at(m, Number(m[2]), Number(m[3]), m[1])],
    // 14/8/2018 can only be read one way; 7/1/2018 can't be, so it is left alone.
    [/\b(\d{1,2})[/.](\d{1,2})[/.]((?:19|20)\d\d)\b/, (m) => {
      const [a, b] = [Number(m[1]), Number(m[2])]
      return a > 12 || a === b ? at(m, b, a, m[3]) : b > 12 ? at(m, a, b, m[3]) : null
    }],
    [new RegExp(`\\b(?:in|during|since|around|every|until|early|late|mid)[ -](?:early |late |mid[ -]?)?${M}${Y}`, 'i'), (m) => at(m, monthOf(m[1]!), null, m[2])],
    [new RegExp(`\\b${M} ((?:19|20)\\d\\d)\\b`, 'i'), (m) => at(m, monthOf(m[1]!), null, m[2])],
  ]
  for (const [re, read] of tries) {
    const m = re.exec(text)
    const found = m && read(m)
    if (found) return found
  }
  if (/\b(every|each|always|usually|often)\b/i.test(text)) return null
  const rel = new RegExp(`\\b(?:(the day after tomorrow)|(tomorrow)|(?:on|this|next|coming) (${weekdays.join('|')}))\\b`, 'i').exec(text)
  if (!rel) return null
  const day = midnight(on)
  day.setDate(day.getDate() + (rel[1] ? 2 : rel[2] ? 1 : (weekdays.indexOf(rel[3]!.toLowerCase()) - day.getDay() + 6) % 7 + 1))
  return { month: day.getMonth() + 1, day: day.getDate(), year: day.getFullYear(), from: rel.index, to: rel.index + rel[0].length, relative: true }
}

const isBirthday = (text: string) => /\b(birthday|born)\b/i.test(text)
/** Sad ones are never brought up by themselves, and never with a cake. */
export const isSad = (text: string): boolean => /\b(died|dies|death|passed away|funeral|memorial|cremation)\b/i.test(text)
const comesBack = (text: string) => /\b(anniversary|every year|each year|yearly|annual|annually|got married|were married|(?:is|was|are|were) married on)\b/i.test(text)
const hasBeen = (text: string) => /\b(was|were|started|began|moved|bought|joined|left|got|had|finished|went|met|graduated|retired|quit|visited)\b/i.test(text)

/** The date in a fact, and whether it comes back, is still to come, or has been. `on`: the day it was kept (wall clock). */
export function dateIn(text: string, on = new Date()): FoundDate | null {
  const f = find(text, on)
  if (!f) return null
  const { relative, ...found } = f
  if ((isBirthday(text) || comesBack(text)) && !relative && !isSad(text)) return { ...found, repeat: 'yearly' }
  const today = midnight(on)
  if (found.year === null) {
    if (/\b(died|death|passed away)\b/i.test(text) || (hasBeen(text) && !/\b(will|going to)\b/i.test(text))) return { ...found, repeat: 'past' }
    // "The school play is on the 12th of March": the next one.
    const next = nextDate(found.month, found.day ?? daysIn(found.month, null), today)
    return { ...found, year: next.getFullYear(), repeat: 'once' }
  }
  return { ...found, repeat: new Date(found.year, found.month - 1, found.day ?? daysIn(found.month, found.year)) < today ? 'past' : 'once' }
}

/** Is this a date the robot should speak up about without being told to? */
export const worthReminding = (text: string, date: FactDate | null): boolean => Boolean(date?.day) && date!.repeat !== 'past' && !/\b(died|death|passed away)\b/i.test(text)

/** When a fact's date comes round next, today included (wall clock, midnight). Null when it has been, or has no day. */
export function nextTime(date: FactDate | null, today: Date): Date | null {
  if (!date?.day || date.repeat === 'past') return null
  const from = midnight(today)
  if (date.repeat === 'once') {
    const d = new Date(date.year!, date.month - 1, date.day)
    return d < from ? null : d
  }
  // The 29th of February is the 28th in the years without one.
  const inYear = (y: number) => new Date(y, date.month - 1, Math.min(date.day!, daysIn(date.month, y)))
  const d = inYear(from.getFullYear())
  return d < from ? inYear(from.getFullYear() + 1) : d
}
export const daysBetween = (from: Date, to: Date): number => Math.round((midnight(to).getTime() - midnight(from).getTime()) / 86_400_000)

// --- saying it ------------------------------------------------------------------------------------

export interface Listener {
  /** The owner's name in the settings, or ''. */
  owner: string
  /** Whether the robot is talking to the owner ("your aunt's birthday") or to somebody else ("Sam's aunt's birthday"). */
  known: boolean
}

const quoted = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Turns "Sam's aunt" and "my aunt" into "your aunt", for telling Sam. */
function toYou(text: string, { owner, known }: Listener): string {
  const mine = owner ? `(?:${quoted(owner)}|the owner)` : 'the owner'
  if (!known) return text.replace(/^(?:my|their) /i, owner ? `${owner}'s ` : 'my owner\'s ')
  let t = text.replace(new RegExp(`^(?:${mine}(?:'s|’s)|my|their) `, 'i'), 'your ')
  t = t.replace(/^i(?:'m| am) /i, 'you\'re ').replace(/^i(?:'ve| have) /i, 'you have ').replace(/^i /i, 'you ').replace(/\bmy\b/gi, 'your')
  // "Sam has a dentist appointment"; with a "his" or "her" further on, the name is left as it is.
  if (!/\b(his|her|their|him|them)\b/i.test(t)) t = t.replace(new RegExp(`^${mine} has `, 'i'), 'you have ')
  return t.replace(/^(The|A|An|Our|His|Her) /, (w) => w.toLowerCase())
}

/** What a dated fact is about, without its date: "your aunt's birthday", or "the plumber comes". */
export function dateLabel(text: string, listener: Listener, on = new Date()): { label: string; noun: boolean } {
  const t = text.trim().replace(/[.!]+$/, '')
  const f = find(t, on)
  if (!f) return { label: toYou(t.replace(/^(.+?) (?:was|were) born\b.*$/i, '$1\'s birthday'), listener), noun: / birthday$/i.test(t) }
  const before = t.slice(0, f.from)
  const after = t.slice(f.to).replace(/^[\s,:]+/, '')
  const lead = /^(.*?)(?:,? (is|are|was|were|falls|will be|happens|takes place))?(?:,? (?:on|since|from|by|for|in|around|this|next))?(?: (?:sun|mon|tues|wednes|thurs|fri|satur)day)?[\s,]*$/i.exec(before)
  const head = (lead?.[1] ?? before).trim()
  if (!head || /^(on|in|by|from|since)$/i.test(head)) return { label: toYou(after, listener), noun: false }
  const born = /^(.+?) (?:was|were) born$/i.exec(head)
  if (born) return { label: toYou(`${born[1]}'s birthday`, listener), noun: true }
  return { label: toYou([head, after].filter(Boolean).join(' '), listener), noun: Boolean(lead?.[2]) }
}

/** "the fourteenth of August". */
export const spokenDay = (month: number, day: number): string => `the ${ordinal(day)} of ${monthLabel(month)}`

/** The reminder itself: "In one week, on the fourteenth of August, it's your aunt's birthday." */
export function dateSentence(fact: { text: string; date: FactDate; createdOn?: Date }, next: Date, days: number, listener: Listener): string {
  const { label, noun } = dateLabel(fact.text, listener, fact.createdOn)
  const count = days === 7 ? 'one week' : `${numberWords(days)} days`
  const soon = `In ${count}, on ${spokenDay(next.getMonth() + 1, next.getDate())}`
  const years = fact.date.repeat === 'yearly' && fact.date.year ? next.getFullYear() - fact.date.year : 0
  if (years > 0 && !noun) {
    const since = `it's ${years === 1 ? 'a year' : `${numberWords(years)} years`} since ${label}`
    return `${days > 1 ? soon : days === 1 ? 'Tomorrow' : 'Today'} ${since}.`
  }
  const turns = years > 0 && isBirthday(fact.text) ? ` That makes ${numberWords(years)}.` : ''
  if (noun) return `${days > 1 ? `${soon}, it's` : days === 1 ? 'Tomorrow is' : 'Today is'} ${label}.${turns}`
  return `${days > 1 ? soon : days === 1 ? 'Tomorrow' : 'Today'}: ${label}.`
}

// --- asking for dates -----------------------------------------------------------------------------

export interface AskedDates {
  /** Wall-clock days, both included. */
  from: Date
  to: Date
  /** "In August", "On the third of August", "Coming up". */
  label: string
  /** Only birthdays, or only anniversaries, were asked for. */
  only?: 'birthday' | 'anniversary'
}

const period = `(?:(?:in |during |for |on |over )?(?:the )?(?:month of )?(this week|next week|this month|next month|this year|${months.join('|')}|(?:the )?(?:\\d{1,2}(?:st|nd|rd|th)?|${dayWords.map((w) => w.replace('-', '[ -]')).join('|')})(?: of)? (?:${months.join('|')})|(?:${months.join('|')}) (?:the )?\\d{1,2}(?:st|nd|rd|th)?)|(coming up|soon|next))`

/** The days a few words name: "in august", "on the 14th of august", "next month", "coming up". */
export function periodIn(said: string, now: Date): Omit<AskedDates, 'only'> | null {
  const m = new RegExp(`^${period}$`).exec(said.trim())
  if (!m) return null
  const today = midnight(now)
  const plus = (n: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n)
  const word = m[1]
  if (!word) return { from: today, to: plus(60), label: 'Coming up' }
  const monday = (today.getDay() + 6) % 7
  const monthAt = (y: number, mo: number, label: string) => ({ from: new Date(y, mo, 1), to: new Date(y, mo + 1, 0), label })
  switch (word) {
    case 'this week': return { from: today, to: plus(6 - monday), label: 'This week' }
    case 'next week': return { from: plus(7 - monday), to: plus(13 - monday), label: 'Next week' }
    case 'this month': return monthAt(today.getFullYear(), today.getMonth(), 'This month')
    case 'next month': return monthAt(today.getFullYear(), today.getMonth() + 1, 'Next month')
    case 'this year': return { from: today, to: new Date(today.getFullYear(), 11, 31), label: 'This year' }
  }
  const single = months.indexOf(word)
  if (single >= 0) return monthAt(today.getFullYear() + (single < today.getMonth() ? 1 : 0), single, `In ${monthLabel(single + 1)}`)
  const f = find(word, now)
  if (!f?.day) return null
  const day = nextDate(f.month, f.day, today)
  return { from: day, to: day, label: `On ${spokenDay(f.month, f.day)}` }
}

/**
 * "What happens in August?", "any birthdays coming up?", "what's on the 14th of August?": a question
 * about the days themselves. `t` is lowercase without punctuation (normalizeHeard does that).
 */
export function askedDates(t: string, now: Date): AskedDates | null {
  const s = t.replace(/^(?:(?:no|nope|just|and|but|so|okay|please) )+/, '').replace(/^(?:tell me|do you know|let me know|show me|i want to know|can you tell me|could you tell me)(?: about)? /, '').replace(/ (?:in general|generally|at all|again|for me)$/, '')
  const which = /\bbirthdays?\b/.test(s) ? 'birthday' : /\banniversar(?:y|ies)\b/.test(s) ? 'anniversary' : undefined
  const ask = [
    `^(?:what(?:'?s| is| are| do i have| do we have| have i got| have we got)?|is there|are there|do i have|do we have|have i got|got|have you got|which|who has|who'?s got|whose|who|list|the|my|all)?(?: (?:anything|something|any|a|the|my|happens|happened|happening|going on|on|up|special|important|planned|dates?|days?|events?|plans?|birthdays?|anniversar(?:y|ies)|is|are|it|there|coming))* ${period}$`,
    `^(?:any|anything|something)(?: (?:special|important|planned|happening|going on|on|dates?|days?|events?|plans?|birthdays?|anniversar(?:y|ies)|coming))* ${period}$`,
  ].map((re) => new RegExp(re).exec(s)).find(Boolean)
  if (ask) {
    // The period stands at the end: the longest tail that names one.
    const words = s.split(' ')
    for (let i = 1; i < words.length; i++) {
      const p = periodIn(words.slice(i).join(' '), now)
      if (!p) continue
      const head = words.slice(0, i).join(' ')
      // "What's August?" and "who's next?" ask something else.
      if (!which && !/\b(happen\w*|going on|on|special|important|planned|dates?|days?|events?|plans?|anything|something|do (?:i|we) have|have (?:i|we) got|up)\b/.test(head) && p.label !== 'Coming up') return null
      if (!which && p.label === 'Coming up' && !/coming up$/.test(s)) return null
      return { ...p, ...(which ? { only: which } : {}) }
    }
  }
  if (which && /^(?:what|which|whose|when are|list|all)(?: (?:all|the|my|birthdays?|anniversar(?:y|ies)|dates?))*(?: (?:do you know|do you have|have you got|do you remember|are there))?$/.test(s)) {
    return { from: midnight(now), to: new Date(now.getFullYear() + 1, now.getMonth(), now.getDate() - 1), label: 'I know of these', only: which }
  }
  return null
}

/** Does a dated fact fall in these days? History ("on the 3rd of August 2018") counts by its day of the year. */
export function fallsIn(date: FactDate, span: { from: Date; to: Date }): Date | null {
  for (let y = span.from.getFullYear(); y <= span.to.getFullYear(); y++) {
    if (date.repeat === 'once' && date.year !== y) continue
    // Only a month is known: it counts when that whole month, or part of it, was asked for.
    const first = new Date(y, date.month - 1, date.day === null ? 1 : Math.min(date.day, daysIn(date.month, y)))
    const last = date.day === null ? new Date(y, date.month, 0) : first
    if (date.day === null && span.from.getTime() === span.to.getTime()) continue
    if (last >= span.from && first <= span.to) return first
  }
  return null
}
