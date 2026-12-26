// The dates in the robot's memory: answering "what happens in August?", and bringing a birthday or an
// appointment up by itself a week before, the day before and on the day. One robot says it, once;
// when nobody seems to have been there, it is said one more time when somebody is.
import { spokenTime } from '../../shared/commands'
import type { AskedDates, Listener } from '../../shared/facts'
import { dateLabel, dateSentence, daysBetween, fallsIn, isSad, nextTime, spokenDay } from '../../shared/facts'
import type { Hidden } from '../../shared/demo'
import type { Personality } from '../../shared/personality'
import { speechify } from '../../shared/personality'
import type { RobotSummary } from '../../shared/protocol'
import type { CalendarEvent } from './calendar'
import { knownEvents, localEvents, upcomingEvents } from './calendar'
import { baseVars, knowsWho, line, listWords, personalityFor } from './character'
import { now } from './db'
import { teller } from './follow'
import type { Remembered, Stage, Told } from './memory'
import { allMemories, getMemory, saveTold, wallNow } from './memory'
import { alert } from './notify'
import type { PhoneNote } from './phone'
import { tellPhone } from './phone'
import { fromWallClock, pendingReminders, toWallClock } from './reminders'
import { robotsToTell } from './robots'
import { getSettings, settingsFor } from './settings'

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const keptOn = (m: Remembered): Date => toWallClock(new Date(m.createdAt))

/** Who hears it: the owner ("your aunt"), or people who may be somebody else. */
function listener(robotId: string | null): Listener {
  return { owner: settingsFor(robotId).ai.ownerName, known: knowsWho(robotId) }
}

// --- what is coming up ----------------------------------------------------------------------------

export interface Upcoming {
  fact: Remembered
  /** The day it is, and how many days off. */
  next: Date
  days: number
}

/** Every date still to come, nearest first. */
export function upcomingDates(): Upcoming[] {
  const today = wallNow()
  return allMemories().flatMap((fact) => {
    const next = nextTime(fact.date, today)
    return next ? [{ fact, next, days: daysBetween(today, next) }] : []
  }).sort((a, b) => a.days - b.days || a.fact.id - b.fact.id)
}

/** A fact with the day it comes round next, for the portal. */
export function withNext(fact: Remembered): Remembered & { next: { on: string; days: number } | null } {
  const today = wallNow()
  const next = nextTime(fact.date, today)
  return { ...fact, next: next && { on: dayKey(next), days: daysBetween(today, next) } }
}

export interface Waiting extends Upcoming { stage: Stage; told?: Told }

const stageOf = (days: number): Stage | null => (days === 0 ? 'day' : days === 1 ? 'before' : days <= 7 ? 'week' : null)
/** How long after saying something a word or a touch counts as an answer to it. */
const ANSWER_MS = 3 * 60_000

/**
 * The dates to bring up now: today's, tomorrow's and those a week off ("in five days", when nobody
 * was there on the seventh). `new`: only the ones that have not been told. `all`: also what was told
 * about today and tomorrow already, for when somebody asks about their day.
 */
export function datesWaiting(which: 'new' | 'all' = 'new'): Waiting[] {
  const { day } = getSettings()
  const wanted: Record<Stage, boolean> = { week: day.dateWeekBefore, before: day.dateDayBefore, day: day.dateOnDay }
  return upcomingDates().flatMap((u) => {
    const stage = stageOf(u.days)
    if (!stage || !u.fact.remind || !wanted[stage]) return []
    const told = u.fact.told.find((t) => t.on === dayKey(u.next) && t.stage === stage)
    if (which === 'all' && stage !== 'week') return [{ ...u, stage, told }]
    // Told about it only today (or this week): no need to say it straight back.
    const kept = daysBetween(keptOn(u.fact), u.next)
    if (kept < (stage === 'week' ? 8 : stage === 'before' ? 2 : 1)) return []
    return told ? [] : [{ ...u, stage }]
  })
}

/** Said, but to an empty room as far as it could tell, and somebody has been about since: worth saying once more. */
function unheard(robots: RobotSummary[]): Waiting[] {
  return upcomingDates().flatMap((u) => {
    const stage = stageOf(u.days)
    const told = stage && u.fact.remind ? u.fact.told.find((t) => t.on === dayKey(u.next) && t.stage === stage) : undefined
    if (!told || told.seen || told.tries >= 2) return []
    const since = Date.parse(told.at) + ANSWER_MS
    return robots.some((r) => r.lastActive && Date.parse(r.lastActive) > since) ? [{ ...u, stage: stage!, told }] : []
  })
}

/** One sentence for each. */
export function sentencesFor(dates: Upcoming[], robotId: string | null): string[] {
  const to = listener(robotId)
  return dates.slice(0, 5).map((d) => dateSentence({ text: d.fact.text, date: d.fact.date!, createdOn: keptOn(d.fact) }, d.next, d.days, to))
}

/** Writes down that these were told. `heard`: somebody was talking to the robot, so they got it. */
export function noteTold(dates: Upcoming[], robotId: string, heard: boolean): void {
  for (const d of dates.slice(0, 5)) {
    const stage = stageOf(d.days)
    const fact = getMemory(d.fact.id)
    if (!stage || !fact) continue
    const on = dayKey(d.next)
    const before = fact.told.find((t) => t.on === on && t.stage === stage)
    saveTold(fact.id, [...fact.told.filter((t) => t !== before), { on, stage, at: now(), robotId, tries: (before?.tries ?? 0) + 1, seen: before?.seen ?? (heard ? now() : null) }])
  }
}

// --- by itself --------------------------------------------------------------------------------------

/** Ticks off what somebody has answered: they spoke to that robot, or touched it, soon after it was said. */
function noteAnswers(robots: RobotSummary[]): void {
  for (const fact of allMemories()) {
    const told = fact.told.map((t) => {
      if (t.seen) return t
      const at = robots.find((r) => r.id === t.robotId)?.lastActive
      const after = at ? Date.parse(at) - Date.parse(t.at) : -1
      return after > 1500 && after <= ANSWER_MS ? { ...t, seen: at! } : t
    })
    if (told.some((t, i) => t !== fact.told[i])) saveTold(fact.id, told)
  }
}

/** Ticks off the last thing it brought up about a fact ("got it", tapped in the portal or on a phone). */
export function gotIt(id: number): boolean {
  const told = getMemory(id)?.told ?? []
  if (!told.length) return false
  saveTold(id, told.map((t, i) => (i === told.length - 1 && !t.seen ? { ...t, seen: now() } : t)))
  return true
}

/** What your phone gets about these dates: one message, with a button to tick them off. */
function phoneNote(dates: Waiting[]): Omit<PhoneNote, 'kind'> {
  const to = listener(null)
  const label = (d: Waiting) => dateLabel(d.fact.text, to, keptOn(d.fact)).label.replace(/^./, (c) => c.toUpperCase())
  return {
    key: `dates-${dates.map((d) => `${d.fact.id}-${dayKey(d.next)}-${d.stage}`).join('|')}`,
    title: dates.length === 1 ? label(dates[0]!) : `${dates.length} dates to remember`,
    body: sentencesFor(dates, null).join(' '),
    actions: dates.slice(0, 3).map((d) => ({ title: dates.length === 1 ? 'Got it' : `Got it: ${label(d)}`.slice(0, 40), url: `/api/memories/${d.fact.id}/seen` })),
  }
}

/** Its sensor says nobody is there, and then it keeps this sort of thing to itself. */
const emptyRoom = (r: RobotSummary): boolean => {
  const { presence } = settingsFor(r.id)
  return presence.enabled && presence.quietWhenAway && r.state.present === false
}

/** No robot is on, or nobody is near one: your phone gets it. A robot says it once more when you are back. */
function datesToPhone(): void {
  const dates = datesWaiting('new').slice(0, 5)
  if (dates.length && tellPhone({ kind: 'reminder', ...phoneNote(dates) })) noteTold(dates, '', false)
}

/** Called every few seconds. */
export async function tickDates(): Promise<void> {
  const robots = robotsToTell().filter((r) => r.online)
  noteAnswers(robots)
  const hour = wallNow().getHours()
  if (robots.every(emptyRoom)) {
    if (hour >= 9 && hour < 21) datesToPhone()
    return
  }
  if (hour < 5 || hour >= 21) return
  const robot = teller(robots, 'memory')
  if (!robot) return
  const quiet = robot.lastActive ? Date.now() - Date.parse(robot.lastActive) : Infinity
  // Not in the middle of a chat. Before nine only when somebody is up: they just used it, or it sees them.
  if (quiet < 20_000 || (hour < 9 && quiet > 5 * 60_000 && !robot.state.present)) return
  const dates = [...datesWaiting('new'), ...unheard(robots)].slice(0, 5)
  if (!dates.length) return
  noteTold(dates, robot.id, false)
  const p = await personalityFor(robot.id)
  const vars = baseVars(p, robot.id)
  const items = sentencesFor(dates, robot.id).join(' ')
  const today = dates.some((d) => d.days === 0 && d.fact.date!.repeat === 'yearly' && !isSad(d.fact.text))
  const sad = dates.some((d) => isSad(d.fact.text))
  const text = speechify(await line(p, 'date_reminder', { ...vars, items }), { maxSentences: 10 }).text || items
  await alert({
    kind: 'reminder', text, robotId: robot.id,
    scroll: dateLabel(dates[0]!.fact.text, listener(robot.id), keptOn(dates[0]!.fact)).label.replace(/^./, (c) => c.toUpperCase()).slice(0, 60),
    expression: sad ? 'neutral' : today ? 'excited' : 'happy',
    chest: sad ? 'heartbeat' : today ? 'cake' : 'calendar',
    gesture: sad ? 'none' : today ? 'cheer' : 'wave',
    // (Said a second time because nobody was there: the phone had it the first time.)
    phone: dates.some((d) => !d.told) ? phoneNote(dates.filter((d) => !d.told)) : false,
  })
}

// --- when asked --------------------------------------------------------------------------------------

/** What its memory has on today (0) or tomorrow (1), a sentence each. */
export function datesOn(offset: 0 | 1, robotId: string | null): string[] {
  return sentencesFor(upcomingDates().filter((d) => d.days === offset), robotId)
}

/**
 * Everything of the owner's own in these days, as sentences: dates from its memory first, then the
 * calendar and reminders. Empty when it knows of nothing.
 */
export async function datesFor(asked: AskedDates, robotId: string | null, hide?: Partial<Hidden>): Promise<string> {
  const from = new Date(asked.from.getFullYear(), asked.from.getMonth(), asked.from.getDate())
  const to = new Date(asked.to.getFullYear(), asked.to.getMonth(), asked.to.getDate())
  const single = from.getTime() === to.getTime()
  const owner = listener(robotId)
  const about = { birthday: /\b(birthday|born)\b/i, anniversary: /\b(anniversary|married|wedding)\b/i }
  const facts = allMemories().flatMap((fact) => {
    const at = fact.date && (!asked.only || about[asked.only].test(fact.text)) ? fallsIn(fact.date, { from, to }) : null
    return at ? [{ fact, at }] : []
  }).sort((a, b) => a.at.getTime() - b.at.getTime() || a.fact.id - b.fact.id)
  const named: string[] = []
  const rest: string[] = []
  for (const { fact, at } of facts) {
    const { label, noun } = dateLabel(fact.text, owner, keptOn(fact))
    const day = fact.date!.day ? spokenDay(at.getMonth() + 1, at.getDate()) : null
    if (noun) named.push(`${label}${single || !day ? '' : ` on ${day}`}`)
    // "Started working on the 3rd of August 2018": that year belongs to the fact, so it is said as it was told.
    else rest.push(fact.date!.repeat === 'past' || !day ? `${fact.text.replace(/[.!?]+$/, '')}.` : `${single ? '' : `On ${day}: `}${label}.`)
  }
  const parts: string[] = []
  if (named.length) parts.push(`${asked.label}: ${listWords(named.slice(0, 8))}.`)
  if (rest.length) parts.push(...(named.length ? rest : [`${asked.label}: ${rest[0]}`, ...rest.slice(1)]).slice(0, 4))
  if (!asked.only) {
    const inside = (iso: string, end = iso) => {
      const a = toWallClock(new Date(iso))
      const b = toWallClock(new Date(Math.max(Date.parse(iso), Date.parse(end) - 1)))
      return a < new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) && b >= from
    }
    const when = (iso: string, allDay = false) => {
      const at = toWallClock(new Date(iso))
      return `${single ? '' : ` on ${spokenDay(at.getMonth() + 1, at.getDate())}`}${allDay ? '' : ` at ${spokenTime(at)}`}`
    }
    if (!hide?.calendar) {
      const fed = (await upcomingEvents().catch(() => ({ events: knownEvents() }))).events
      const known = new Set(fed.map((e) => e.localId).filter(Boolean))
      // (The feeds are read a few weeks ahead; its own calendar as far as was asked.)
      const own = localEvents(fromWallClock(from), fromWallClock(new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1)))
      const events: CalendarEvent[] = [...fed, ...own.filter((e) => !known.has(e.localId))].filter((e) => inside(e.start, e.end) && Date.parse(e.end) > Date.now()).sort((a, b) => a.start.localeCompare(b.start))
      if (events.length) parts.push(`In your calendar: ${listWords(events.slice(0, 5).map((e) => `${e.title}${when(e.start, e.allDay)}`))}${events.length > 5 ? ', and more' : ''}.`)
    }
    if (!hide?.reminders) {
      const reminders = pendingReminders({ robotId, kind: 'reminder' }).filter((r) => inside(r.dueAt))
      if (reminders.length) parts.push(`${reminders.length === 1 ? 'A reminder' : 'Reminders'}: ${listWords(reminders.slice(0, 5).map((r) => `${r.text}${when(r.dueAt)}`))}.`)
    }
  }
  return parts.join(' ')
}

/** What it says after keeping a fact that it is going to bring up: when that will be. Null for any other fact. */
export async function savedLine(p: Personality, robotId: string | null, kept: Remembered | null): Promise<string | null> {
  if (!kept?.remind) return null
  const { day } = getSettings()
  const next = nextTime(kept.date, wallNow())
  const days = next ? daysBetween(wallNow(), next) : 0
  const when = [day.dateWeekBefore && days > 7 ? 'a week before' : '', day.dateDayBefore && days > 1 ? 'the day before' : '', day.dateOnDay && days > 0 ? 'on the day' : ''].filter(Boolean)
  return when.length ? line(p, 'remember_date', { ...baseVars(p, robotId), when: listWords(when), what: kept.text }) : null
}

/** For the AI: when a dated fact comes round. */
export function dateNote(m: Remembered): string {
  const next = nextTime(m.date, wallNow())
  if (!next) return ''
  const days = daysBetween(wallNow(), next)
  return ` (${m.date!.repeat === 'yearly' ? 'every year, next ' : ''}${next.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(',', '')}: ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`})`
}

/** For the AI: what it brought up by itself today, so that "what should I get her?" makes sense. */
export function toldToday(robotId: string | null): string[] {
  const today = dayKey(wallNow())
  return allMemories().filter((m) => m.told.some((t) => (!robotId || t.robotId === robotId) && dayKey(toWallClock(new Date(t.at))) === today)).map((m) => m.text)
}
