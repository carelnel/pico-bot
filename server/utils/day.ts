// The day ahead: what's in the calendar, the weather in a sentence, the morning briefing, meeting
// and rain alerts, focus sessions, and the timer countdown on the chest.
import { numberWords, spokenDuration, spokenTime } from '../../shared/commands'
import { zonedDate } from '../../shared/clock'
import { framesToHex, numberFrame } from '../../shared/marquee'
import type { Personality } from '../../shared/personality'
import { speechify } from '../../shared/personality'
import type { BriefingKey, SoundMode } from '../../shared/settings'
import { briefingFor } from '../../shared/settings'
import type { CalendarEvent } from './calendar'
import { knownEvents, upcomingEvents } from './calendar'
import { baseVars, line, listWords, personalityFor } from './character'
import { kvGet, kvSet } from './db'
import { alert, modernFirmware, setSoundMode } from './notify'
import { listItems, pendingReminders, toWallClock } from './reminders'
import { listRobots, queueCommand, robotsToTell } from './robots'
import { getSettings, timeZone, settingsFor } from './settings'
import { getWeather } from './weather'
import { pinnedCountdown } from './people'
import { datesWaiting, noteTold, sentencesFor } from './dates'
import { whoSeesYou, willTell } from './follow'
import { habitsLeft } from './habits'
import { headlineWords } from './news'
import { demoForId } from './demo'

const wallNow = () => zonedDate(timeZone())
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const todayKey = () => dayKey(wallNow())

// --- weather in words -------------------------------------------------------------------------------

/** Now and today (day 0), tomorrow (1), or the next three days ("week"). Null when no place is set. */
export async function weatherSentence(which: 0 | 1 | 'week' = 0): Promise<{ text: string; icon: string } | null> {
  const report = await getWeather().catch(() => null)
  if (!report) return null
  const deg = (n: number) => `${numberWords(n)} degrees`
  const rain = (chance: number) => {
    const tens = numberWords(Math.round(chance / 10) * 10)
    return chance >= 30 ? `${/^e/.test(tens) ? 'an' : 'a'} ${tens} percent chance of rain` : 'it should stay dry'
  }
  if (which === 'week') {
    const names = ['Today', 'Tomorrow']
    const parts = report.days.slice(0, 3).map((d, i) => {
      const name = names[i] ?? new Date(`${d.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })
      return `${name}, ${d.text.toLowerCase()}, ${numberWords(d.min)} to ${numberWords(d.max)}`
    })
    return { text: `${parts.join('. ')}.`, icon: report.days[1]?.icon ?? report.current.icon }
  }
  if (which === 1) {
    const d = report.days[1]
    if (!d) return null
    return { text: `${d.text.toLowerCase()}, ${numberWords(d.min)} to ${numberWords(d.max)} degrees, and ${rain(d.rainChance)}.`, icon: d.icon }
  }
  const nowW = report.current
  const today = report.days[0]
  let text = `It's ${deg(nowW.temperature)} and ${nowW.text}`
  if (Math.abs(nowW.feelsLike - nowW.temperature) >= 3) text += `, feels more like ${numberWords(nowW.feelsLike)}`
  text += '.'
  if (today) text += ` Today, ${numberWords(today.min)} to ${numberWords(today.max)}, ${today.rainChance >= 30 ? `with ${rain(today.rainChance)}.` : `and ${rain(today.rainChance)}.`}`
  return { text, icon: nowW.icon }
}

// --- the calendar in words --------------------------------------------------------------------------

/** Events on a wall-clock day: 0 is today, 1 tomorrow. All-day events first. */
export function eventsOn(events: CalendarEvent[], dayOffset: number): CalendarEvent[] {
  const day = wallNow()
  day.setDate(day.getDate() + dayOffset)
  const key = dayKey(day)
  return events
    .filter((e) => {
      const start = dayKey(toWallClock(new Date(e.start)))
      const end = dayKey(toWallClock(new Date(Date.parse(e.end) - 1)))
      return start <= key && key <= end
    })
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start))
}

/** "stand-up at nine", "Mum's birthday, all day". */
export function eventPhrase(e: CalendarEvent): string {
  if (e.allDay) return `${e.title}, all day`
  return `${e.title} at ${spokenTime(toWallClock(new Date(e.start)))}`
}

export const agendaWords = (events: CalendarEvent[]): string => listWords(events.slice(0, 6).map(eventPhrase)) + (events.length > 6 ? `, and ${numberWords(events.length - 6)} more` : '')

/** The next thing that hasn't started yet. */
export function nextEvent(events: CalendarEvent[]): CalendarEvent | undefined {
  return events.filter((e) => !e.allDay && Date.parse(e.start) > Date.now()).sort((a, b) => a.start.localeCompare(b.start))[0]
}

/** "stand-up at nine" today, "the dentist tomorrow at ten" further out. */
export function nextEventPhrase(e: CalendarEvent): string {
  const start = toWallClock(new Date(e.start))
  const days = Math.round((new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime() - new Date(wallNow().getFullYear(), wallNow().getMonth(), wallNow().getDate()).getTime()) / 86400_000)
  const day = days === 0 ? '' : days === 1 ? ' tomorrow' : ` on ${start.toLocaleDateString('en-GB', { weekday: 'long' })}`
  return `${e.title}${day} at ${spokenTime(start)}`
}

/**
 * The morning briefing: a greeting, and then the parts you chose for this day of the week, in your
 * order. Dates from its memory are those of today, tomorrow or a week off. `told` is set when this is really
 * going to be said, and says whether somebody is there to hear it: those dates then count as told.
 */
export async function briefingText(robotId: string | null, p?: Personality, told?: { heard: boolean }): Promise<string> {
  const { day } = getSettings()
  const who = p ?? (await personalityFor(robotId))
  const vars = baseVars(who, robotId)
  const wanted = briefingFor(day, wallNow().getDay())
  const has = (key: BriefingKey) => wanted.includes(key)
  const { hide } = demoForId(robotId)
  const events = has('calendar') ? eventsOn((await upcomingEvents().catch(() => ({ events: knownEvents() }))).events, 0) : []
  const weather = has('weather') ? await weatherSentence(0) : null
  const end = wallNow()
  end.setHours(23, 59, 59)
  const reminders = has('reminders') ? pendingReminders({ robotId }).filter((r) => r.kind !== 'timer' && toWallClock(new Date(r.dueAt)).getTime() <= end.getTime()) : []
  // Asked for, it says them again; by itself, only what hasn't been said yet.
  const dates = has('dates') && !hide.memory ? datesWaiting(told && !told.heard ? 'new' : 'all') : []
  if (told && robotId) noteTold(dates, robotId, told.heard)
  const pinned = has('countdown') ? pinnedCountdown() : null
  const habits = has('habits') && !hide.reminders ? habitsLeft() : []
  const todo = has('todo') && !hide.lists ? listItems('todo') : []
  const news = has('news') && day.newsFeeds.length ? await headlineWords().catch(() => '') : ''
  const words: Record<BriefingKey, string> = {
    weather: weather?.text ?? '',
    dates: sentencesFor(dates, robotId).join(' '),
    countdown: !pinned ? '' : pinned.days === 0 ? `Today is the day: ${pinned.label}!` : `${pinned.days === 1 ? 'One day' : `${numberWords(pinned.days)} days`} to go until ${pinned.label}.`,
    calendar: events.length ? `In your calendar: ${agendaWords(events)}.` : weather || reminders.length ? 'Nothing in the calendar.' : '',
    reminders: reminders.length ? `${reminders.length === 1 ? 'One reminder' : `${numberWords(reminders.length)} reminders`}: ${listWords(reminders.slice(0, 4).map((r) => `${r.text || 'an alarm'} at ${spokenTime(toWallClock(new Date(r.dueAt)))}`))}.` : '',
    habits: habits.length ? `Today's ${habits.length === 1 ? 'habit' : 'habits'}: ${listWords(habits.slice(0, 5).map((h) => h.text))}.` : '',
    todo: todo.length ? `On your to-do list: ${listWords(todo.slice(0, 4).map((i) => i.text))}${todo.length > 4 ? `, and ${numberWords(todo.length - 4)} more` : ''}.` : '',
    news: news && `In the news. ${news}`,
  }
  const parts = wanted.map((key) => words[key]).filter(Boolean).map((t) => t.replace(/^./, (c) => c.toUpperCase()))
  parts.unshift(await line(who, parts.length ? 'briefing_intro' : 'briefing_quiet', vars))
  return speechify(parts.join(' '), { maxSentences: 18 }).text
}

/** True the first time it is asked on a day, for things that happen once a day. */
export function firstToday(key: string): boolean {
  const today = todayKey()
  if (kvGet<string>(`once:${key}`, '') === today) return false
  kvSet(`once:${key}`, today)
  return true
}
export const doneToday = (key: string): boolean => kvGet<string>(`once:${key}`, '') === todayKey()

// --- things the scheduler checks ---------------------------------------------------------------------

let calendarReadAt = 0

/** A few minutes before something in the calendar starts. */
export async function tickMeetings(): Promise<void> {
  const settings = getSettings()
  if (settings.calendar.enabled && settings.calendar.feeds.length && Date.now() - calendarReadAt > 5 * 60_000) {
    calendarReadAt = Date.now()
    void upcomingEvents().catch(() => null)
  }
  if (!settings.day.meetingAlerts) return
  const lead = settings.day.meetingLeadMinutes
  const told = kvGet<string[]>('meetings-told', [])
  for (const e of knownEvents()) {
    if (e.allDay) continue
    const minutes = (Date.parse(e.start) - Date.now()) / 60_000
    // The last minute counts down on its chest, without a sound.
    if (lead >= 2 && minutes > 0.25 && minutes <= 1 && !counted.has(`${e.start}|${e.title}`)) {
      counted.add(`${e.start}|${e.title}`)
      const seconds = Math.round(minutes * 60)
      const frames = framesToHex(Array.from({ length: seconds + 1 }, (_, i) => numberFrame(seconds - i)))
      for (const robot of listRobots('paired')) {
        if (robot.online && modernFirmware(robot) && settingsFor(robot.id).sound.mode !== 'dnd') queueCommand(robot.id, { type: 'matrix', frames, ms: 1000, loops: 1, label: `${e.title} starts in a minute`, ambient: true }, 'system')
      }
    }
    if (minutes > lead || minutes < -1) continue
    const key = `${e.start}|${e.title}`
    if (told.includes(key)) continue
    kvSet('meetings-told', [...told.slice(-40), key])
    told.push(key)
    const left = Math.max(0, Math.round(minutes))
    const seeing = whoSeesYou('calendar')
    for (const robot of robotsToTell().filter((r) => !seeing || seeing.includes(r.id))) {
      const p = await personalityFor(robot.id)
      const text = speechify(await line(p, left >= 1 ? 'meeting_soon' : 'meeting_now', { ...baseVars(p, robot.id), event: e.title, duration: spokenDuration(left * 60) })).text
      await alert({ kind: 'calendar', text, scroll: left >= 1 ? `${e.title} in ${left} min` : `${e.title} now`, expression: 'surprised', chest: 'calendar', robotId: robot.id })
    }
  }
}

const counted = new Set<string>()

const sunrise = new Map<string, { from: number; until: number; step: number }>()
/** How bright the robot should be right now because an alarm is near (percent), or nothing. */
export function wakeLightFor(robotId: string): number | undefined {
  const s = sunrise.get(robotId)
  if (!s) return undefined
  if (Date.now() > s.until + 90_000) {
    sunrise.delete(robotId)
    return undefined
  }
  // Five steps from dim to full, so the robot's settings change five times, not every second.
  const progress = Math.min(1, (Date.now() - s.from) / Math.max(1, s.until - s.from))
  return 20 + Math.round(progress * 4) * 20
}

/** A slow sunrise before an alarm: a sun on the chest, sleepy eyes that open, the screen brightening. */
export function tickWakeLight(): void {
  for (const robot of listRobots('paired')) {
    if (!robot.online) continue
    const { day } = settingsFor(robot.id)
    if (!day.wakeLight) continue
    const alarm = pendingReminders({ robotId: robot.id, kind: 'alarm' })[0]
    if (!alarm) continue
    const due = Date.parse(alarm.dueAt)
    const left = due - Date.now()
    if (left <= 20_000 || left > day.wakeLightMinutes * 60_000) continue
    const s = sunrise.get(robot.id)
    if (s && s.until === due) {
      // Half way there its eyes open.
      if (s.step === 0 && Date.now() - s.from > (s.until - s.from) / 2) {
        s.step = 1
        queueCommand(robot.id, { type: 'expression', name: 'neutral', seconds: Math.ceil(left / 1000) }, 'system', 'sunrise before the alarm')
      }
      continue
    }
    sunrise.set(robot.id, { from: Date.now(), until: due, step: 0 })
    queueCommand(robot.id, { type: 'clock', on: false }, 'system', 'sunrise before the alarm')
    queueCommand(robot.id, { type: 'expression', name: 'sleepy', seconds: Math.ceil(left / 2000) }, 'system', 'sunrise before the alarm')
    queueCommand(robot.id, { type: 'chest', name: 'sun', seconds: Math.min(600, Math.ceil(left / 1000)) }, 'system', 'sunrise before the alarm')
  }
}

/**
 * What is left of today, for a first hello that comes too late for the morning briefing: dates from
 * its memory, the rest of the calendar, and the reminders still to come. Empty when there is nothing.
 */
export async function restOfDay(robotId: string): Promise<string> {
  const { day } = getSettings()
  const wanted = briefingFor(day, wallNow().getDay())
  const { hide } = demoForId(robotId)
  const dates = hide.memory ? [] : datesWaiting('new')
  const parts = sentencesFor(dates, robotId)
  noteTold(dates, robotId, true)
  if (day.briefing !== 'off' && !doneToday('briefing')) {
    const now = Date.now()
    const events = wanted.includes('calendar') && !hide.calendar ? eventsOn((await upcomingEvents().catch(() => ({ events: knownEvents() }))).events, 0).filter((e) => e.allDay || Date.parse(e.start) > now) : []
    const end = wallNow()
    end.setHours(23, 59, 59)
    const reminders = wanted.includes('reminders') && !hide.reminders ? pendingReminders({ robotId }).filter((r) => r.kind === 'reminder' && toWallClock(new Date(r.dueAt)).getTime() <= end.getTime()) : []
    if (events.length) parts.push(`Still in your calendar today: ${agendaWords(events)}.`)
    if (reminders.length) parts.push(`And ${reminders.length === 1 ? 'a reminder' : `${numberWords(reminders.length)} reminders`} to come: ${listWords(reminders.slice(0, 4).map((r) => `${r.text} at ${spokenTime(toWallClock(new Date(r.dueAt)))}`))}.`)
    if (events.length || reminders.length) firstToday('briefing')
  }
  return parts.join(' ')
}

/** Gusts from which bins and parasols start to move, per hour. */
const STRONG_GUSTS = { metric: 60, imperial: 38 }

/** Rain on the way, a very hot or cold day, strong wind or a strong sun. */
export async function tickWeather(): Promise<void> {
  const { day, weather } = getSettings()
  if (!weather.enabled || (!day.rainAlerts && !day.temperatureAlerts && !day.windAlerts && !day.uvAlerts)) return
  const hour = wallNow().getHours()
  if (hour < 7 || hour >= 21) return
  const report = await getWeather().catch(() => null)
  if (!report) return
  const wet = (icon: string) => icon === 'rain' || icon === 'storm'
  if (day.rainAlerts && !wet(report.current.icon)) {
    const soon = report.hours.slice(0, 3).some((h) => h.rainChance >= 60 || wet(h.icon))
    const last = kvGet<number>('rain-told', 0)
    if (soon && Date.now() - last > 6 * 3600_000) {
      kvSet('rain-told', Date.now())
      for (const robot of robotsToTell()) {
        const p = await personalityFor(robot.id)
        await alert({ kind: 'weather', text: speechify(await line(p, 'rain_soon', baseVars(p, robot.id))).text, scroll: 'Rain soon', expression: 'surprised', chest: 'rain', robotId: robot.id })
      }
    }
  }
  // Strong wind and strong sun: once a day each, going by the hours that are still to come.
  const strongest = (of: 'gusts' | 'uv') => report.hours.filter((h) => h.time.slice(0, 10) === report.days[0]?.date && typeof h[of] === 'number').reduce<{ time: string; value: number } | null>((best, h) => (best && best.value >= h[of]! ? best : { time: h.time, value: h[of]! }), null)
  const atHour = (time: string) => spokenTime(new Date(`${time.slice(0, 10)}T${time.slice(11, 16)}:00`))
  const wind = day.windAlerts && !doneToday('wind') ? strongest('gusts') : null
  if (wind && wind.value >= STRONG_GUSTS[report.units] && firstToday('wind')) {
    for (const robot of robotsToTell()) {
      const p = await personalityFor(robot.id)
      const what = report.units === 'metric' ? 'kilometres an hour' : 'miles an hour'
      await alert({ kind: 'weather', text: speechify(await line(p, 'windy_day', { ...baseVars(p, robot.id), count: numberWords(wind.value), what, time: atHour(wind.time) })).text, scroll: `Windy: ${wind.value} ${report.units === 'metric' ? 'km/h' : 'mph'}`, expression: 'surprised', chest: 'warning', gesture: 'flap', robotId: robot.id })
    }
  }
  const uv = day.uvAlerts && !doneToday('uv') ? strongest('uv') : null
  if (uv && uv.value >= day.uvFrom && firstToday('uv')) {
    for (const robot of robotsToTell()) {
      const p = await personalityFor(robot.id)
      await alert({ kind: 'weather', text: speechify(await line(p, 'high_uv', { ...baseVars(p, robot.id), count: numberWords(uv.value), time: atHour(uv.time) })).text, scroll: `UV ${uv.value} today`, expression: 'dizzy', chest: 'sun', robotId: robot.id })
    }
  }
  const today = report.days[0]
  if (day.temperatureAlerts && today && !doneToday('temperature')) {
    const hot = report.units === 'metric' ? 32 : 90
    const cold = report.units === 'metric' ? 2 : 36
    const which = today.max >= hot ? 'hot_day' : today.min <= cold ? 'cold_day' : null
    if (which && firstToday('temperature')) {
      for (const robot of robotsToTell()) {
        const p = await personalityFor(robot.id)
        await alert({ kind: 'weather', text: speechify(await line(p, which, { ...baseVars(p, robot.id), temp: numberWords(which === 'hot_day' ? today.max : today.min) })).text, scroll: which === 'hot_day' ? `Hot today: ${today.max}°` : `Cold today: ${today.min}°`, expression: which === 'hot_day' ? 'dizzy' : 'scared', chest: which === 'hot_day' ? 'sun' : 'snow', robotId: robot.id })
      }
    }
  }
}

/** The briefing at a set time each morning. */
export async function tickBriefing(): Promise<void> {
  const { day } = getSettings()
  if (day.briefing !== 'time') return
  const t = wallNow()
  const [h, m] = day.briefingTime.split(':').map(Number)
  const minutes = t.getHours() * 60 + t.getMinutes() - (h! * 60 + m!)
  if (minutes < 0 || minutes > 30 || !firstToday('briefing')) return
  for (const robot of robotsToTell()) {
    await alert({ kind: 'briefing', text: await briefingText(robot.id, undefined, willTell(robot, 'briefing') ? { heard: false } : undefined), scroll: 'Good morning', expression: 'happy', chest: 'calendar', gesture: 'wave', robotId: robot.id })
  }
}

// --- focus sessions ----------------------------------------------------------------------------------

export interface Focus {
  phase: 'focus' | 'break'
  endsAt: string
  seconds: number
  /** The sound mode to go back to. */
  before: SoundMode
  /** Which session of the set this is, and how many there are ("a pomodoro" is several, with breaks between). */
  round?: number
  rounds?: number
  /** When it was started (ms), and how long this break is, for the picture on its face. */
  started?: number
  breakSeconds?: number
  /** Paused: the seconds that were left when it was. */
  pausedLeft?: number
}

export const focusFor = (robotId: string): Focus | null => kvGet<Focus | null>(`focus:${robotId}`, null)

/** A session that is counting down right now: not on a break, not paused. */
export const focusing = (robotId: string): boolean => {
  const f = focusFor(robotId)
  return f?.phase === 'focus' && f.pausedLeft === undefined
}

/** Seconds left in this session or break. */
export const focusLeft = (f: Focus): number => Math.max(0, f.pausedLeft ?? (Date.parse(f.endsAt) - Date.now()) / 1000)

/** Do not disturb on this robot until its session ends. */
const quietFor = (robotId: string, seconds: number): Promise<void> => setSoundMode(robotId, 'dnd', Math.ceil(seconds) + 30)

export async function startFocus(robotId: string, seconds?: number, rounds = 1): Promise<Focus> {
  const settings = settingsFor(robotId)
  const length = Math.min(4 * 3600, seconds ?? settings.day.focusMinutes * 60)
  const running = focusFor(robotId)
  const before = running && (running.phase === 'break' || running.pausedLeft !== undefined) ? (settings.sound.mode === 'dnd' ? running.before : settings.sound.mode) : running?.before ?? settings.sound.mode
  const focus: Focus = { phase: 'focus', endsAt: new Date(Date.now() + length * 1000).toISOString(), seconds: length, before, round: 1, rounds: Math.max(1, Math.min(8, Math.round(rounds))), started: Date.now() }
  kvSet(`focus:${robotId}`, focus)
  await quietFor(robotId, length)
  return focus
}

export async function stopFocus(robotId: string): Promise<boolean> {
  const focus = focusFor(robotId)
  if (!focus) return false
  kvSet(`focus:${robotId}`, null)
  if (focus.phase === 'focus' && focus.pausedLeft === undefined) await setSoundMode(robotId, focus.before === 'dnd' ? 'normal' : focus.before)
  return true
}

/** Holds the session (or the break) where it is: the clock stops and do not disturb lifts until it is carried on. */
export async function pauseFocus(robotId: string): Promise<Focus | null> {
  const focus = focusFor(robotId)
  if (!focus || focus.pausedLeft !== undefined) return null
  const paused: Focus = { ...focus, pausedLeft: Math.round(focusLeft(focus)) }
  kvSet(`focus:${robotId}`, paused)
  if (focus.phase === 'focus') await setSoundMode(robotId, focus.before === 'dnd' ? 'normal' : focus.before)
  return paused
}

export async function resumeFocus(robotId: string): Promise<Focus | null> {
  const focus = focusFor(robotId)
  if (!focus || focus.pausedLeft === undefined) return null
  const { pausedLeft, ...rest } = focus
  const going: Focus = { ...rest, endsAt: new Date(Date.now() + pausedLeft * 1000).toISOString() }
  kvSet(`focus:${robotId}`, going)
  if (going.phase === 'focus') await quietFor(robotId, pausedLeft)
  return going
}

/** The next session of a set starts: after its break, or at once when the break is skipped. */
async function nextRound(robotId: string, focus: Focus): Promise<Focus> {
  const next: Focus = { phase: 'focus', endsAt: new Date(Date.now() + focus.seconds * 1000).toISOString(), seconds: focus.seconds, before: focus.before, round: (focus.round ?? 1) + 1, rounds: focus.rounds, started: focus.started }
  kvSet(`focus:${robotId}`, next)
  await quietFor(robotId, focus.seconds)
  return next
}

/** Cuts a break short. With more sessions to go the next one starts; otherwise the set is over. Null when no break is on. */
export async function skipBreak(robotId: string): Promise<{ next: Focus | null } | null> {
  const focus = focusFor(robotId)
  if (!focus || focus.phase !== 'break') return null
  if ((focus.round ?? 1) < (focus.rounds ?? 1)) return { next: await nextRound(robotId, focus) }
  kvSet(`focus:${robotId}`, null)
  return { next: null }
}

/** How many sessions were finished today, for "how did I do". */
export const focusToday = (): number => kvGet<{ day: string; count: number }>('focus:today', { day: '', count: 0 }).day === todayKey() ? kvGet<{ day: string; count: number }>('focus:today', { day: '', count: 0 }).count : 0

export async function tickFocus(): Promise<void> {
  for (const robot of listRobots('paired')) {
    const focus = focusFor(robot.id)
    if (!focus || focus.pausedLeft !== undefined || Date.parse(focus.endsAt) > Date.now()) continue
    const p = await personalityFor(robot.id)
    const { day } = getSettings()
    const vars = baseVars(p, robot.id)
    const say = async (key: string, extra: Record<string, string> = {}) => speechify(await line(p, key, { ...vars, ...extra })).text
    const round = focus.round ?? 1
    const rounds = focus.rounds ?? 1
    if (focus.phase === 'focus') {
      // Out of do not disturb first, so the "take a break" can be heard.
      await setSoundMode(robot.id, focus.before === 'dnd' ? 'normal' : focus.before)
      kvSet('focus:today', { day: todayKey(), count: focusToday() + 1 })
      if (rounds > 1 && round >= rounds) {
        // The last one of a set: no break to time, just well done.
        kvSet(`focus:${robot.id}`, null)
        await alert({ kind: 'timer', text: await say('focus_set_done', { count: numberWords(rounds) }), scroll: 'All done!', expression: 'excited', chest: 'star', gesture: 'cheer', robotId: robot.id })
        continue
      }
      kvSet(`focus:${robot.id}`, { ...focus, phase: 'break', breakSeconds: day.breakMinutes * 60, endsAt: new Date(Date.now() + day.breakMinutes * 60_000).toISOString() } satisfies Focus)
      const done = rounds > 1 ? await say('focus_round_done', { count: numberWords(round), total: numberWords(rounds), duration: spokenDuration(day.breakMinutes * 60) }) : await say('focus_done', { duration: spokenDuration(day.breakMinutes * 60) })
      const idea = day.breakIdeas ? ` ${await say('break_idea')}` : ''
      await alert({ kind: 'timer', text: `${done}${idea}`, scroll: `Break: ${day.breakMinutes} min`, expression: 'excited', chest: 'cup', gesture: 'cheer', robotId: robot.id })
    } else if (round < rounds) {
      await alert({ kind: 'timer', text: await say('break_done_next', { count: numberWords(round + 1), total: numberWords(rounds), duration: spokenDuration(focus.seconds) }), scroll: `Round ${round + 1}`, expression: 'happy', chest: 'focus', robotId: robot.id })
      // It says so first: once the session is on, it is do not disturb again.
      await nextRound(robot.id, focus)
    } else {
      kvSet(`focus:${robot.id}`, null)
      await alert({ kind: 'timer', text: await say('break_done'), scroll: 'Break over', expression: 'happy', chest: 'focus', robotId: robot.id })
    }
  }
}

// --- the countdown on the chest ----------------------------------------------------------------------

const shown = new Map<string, string>()

/** The minutes left on the soonest timer (or focus session), drawn on the chest, updated as it counts down. */
export function tickCountdown(): void {
  for (const robot of listRobots('paired')) {
    if (!robot.online || !modernFirmware(robot) || !settingsFor(robot.id).day.timerOnChest) continue
    const timer = pendingReminders({ robotId: robot.id, kind: 'timer' })[0]
    const focus = focusFor(robot.id)
    const endsAt = timer ? Date.parse(timer.dueAt) : focus && focus.pausedLeft === undefined ? Date.parse(focus.endsAt) : null
    const total = timer?.seconds ?? focus?.seconds ?? 0
    if (endsAt === null) {
      shown.delete(robot.id)
      continue
    }
    const left = Math.max(0, (endsAt - Date.now()) / 1000)
    if (left > 99 * 60) continue
    // Minutes while there are minutes; the last minute in seconds, a step every quarter minute.
    const value = left > 60 ? Math.ceil(left / 60) : Math.ceil(left / 15) * 15
    const key = `${endsAt}:${left > 60 ? 'm' : 's'}${value}`
    if (shown.get(robot.id) === key || left < 2) continue
    shown.set(robot.id, key)
    const dots = total ? Math.round((8 * (total - left)) / total) : 0
    queueCommand(robot.id, { type: 'matrix', frames: framesToHex([numberFrame(value, dots)]), ms: 1000, loops: 0, seconds: left > 60 ? 75 : 20, label: left > 60 ? `${value} min left` : `${value} s left`, ambient: true }, 'quirk')
  }
}
