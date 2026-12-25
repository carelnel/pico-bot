// Small things built on the counts and the presence sensor: standing guard, reminders kept for
// when you are back, the chest as a lamp, a cheer for a new badge, the week in a sentence.
import { spokenTime } from '../../shared/commands'
import type { RobotSummary } from '../../shared/protocol'
import { speechify } from '../../shared/personality'
import { baseVars, line, personalityFor } from './character'
import { kvGet, kvSet } from './db'
import type { Settings } from '../../shared/settings'
import { getSettings, settingsFor } from './settings'
import { fireHook } from './hooks'
import { alert, soundNow } from './notify'
import { listRobots, queueCommand } from './robots'
import { charts, newBadges, tally, today } from './stats'
import { listReports, report } from './diagnostics'

// --- guard mode -------------------------------------------------------------------------------------

interface Guard { since: number; sightings: number[] }
const guardKey = (robotId: string) => `guard:${robotId}`
export const guarding = (robotId: string) => kvGet<Guard | null>(guardKey(robotId), null)

export function startGuard(robotId: string): void {
  kvSet(guardKey(robotId), { since: Date.now(), sightings: [] } satisfies Guard)
}

/** Ends the watch. Says how many times somebody came by, and when the last time was. */
export function stopGuard(robotId: string): { count: number; last: Date | null; minutes: number } | null {
  const g = guarding(robotId)
  if (!g) return null
  kvSet(guardKey(robotId), null)
  // Whoever showed up in the last few minutes is you, coming back to say so.
  g.sightings = g.sightings.filter((t) => Date.now() - t > 180_000)
  return { count: g.sightings.length, last: g.sightings.length ? new Date(g.sightings[g.sightings.length - 1]!) : null, minutes: Math.round((Date.now() - g.since) / 60_000) }
}

/** Someone showed up while it stood guard: it says so out loud, writes it down and tells the other system. True when it did. */
export async function guardSees(robot: RobotSummary): Promise<boolean> {
  const g = guarding(robot.id)
  // The first minute is you, walking away.
  if (!g || Date.now() - g.since < 60_000) return false
  const last = g.sightings[g.sightings.length - 1]
  g.sightings.push(Date.now())
  kvSet(guardKey(robot.id), { ...g, sightings: g.sightings.slice(-50) })
  void fireHook('guard', robot, { sightings: g.sightings.length })
  // Somebody hovering is one visit, not ten warnings.
  if (last && Date.now() - last < 120_000) return true
  const p = await personalityFor(robot.id)
  const text = speechify(await line(p, 'guard_alert', baseVars(p, robot.id))).text
  await alert({ kind: 'message', text, scroll: 'On guard', expression: 'angry', chest: 'warning', gesture: 'flap', robotId: robot.id })
  return true
}

// --- "remind me when I'm back" ------------------------------------------------------------------------

interface Kept { text: string; robotId: string | null; at: number }
export const keptForReturn = () => kvGet<Kept[]>('on-return', [])

export function keepForReturn(text: string, robotId: string | null): void {
  kvSet('on-return', [...keptForReturn(), { text, robotId, at: Date.now() }].slice(-20))
}

/** What was kept for this moment, taken off the list. Only things asked at least two minutes ago: you have to have left first. */
export function takeForReturn(robotId: string): string[] {
  const all = keptForReturn()
  const due = all.filter((k) => (k.robotId === null || k.robotId === robotId) && Date.now() - k.at > 120_000)
  if (due.length) kvSet('on-return', all.filter((k) => !due.includes(k)))
  return due.map((k) => k.text)
}

// --- the chest as a lamp ------------------------------------------------------------------------------

export function lamp(robotId: string, on: boolean): void {
  if (on) queueCommand(robotId, { type: 'matrix', frames: 'ffffffffffffffff', ms: 1000, loops: 0, seconds: 600, label: 'Lamp' }, 'system')
  else queueCommand(robotId, { type: 'chest', name: settingsFor(robotId).chest.idleAnimation }, 'system')
  kvSet(`lamp:${robotId}`, on ? Date.now() : null)
  lampSent.delete(robotId)
}

// When each robot's lamp was last sent again. Going by the time since then (not by the clock's
// seconds) means a late or skipped tick can't leave the lamp dark for nine minutes.
const lampSent = new Map<string, number>()

/** The lamp stays on for as long as it is wanted: the drawing is sent again before it runs out. */
export function tickLamp(): void {
  for (const robot of listRobots('paired')) {
    const since = kvGet<number | null>(`lamp:${robot.id}`, null)
    if (!since || !robot.online) continue
    // Four hours is long enough to have been forgotten.
    if (Date.now() - since > 4 * 3600_000) lamp(robot.id, false)
    else if (Date.now() - Math.max(since, lampSent.get(robot.id) ?? 0) >= 540_000 && lampSent.set(robot.id, Date.now())) queueCommand(robot.id, { type: 'matrix', frames: 'ffffffffffffffff', ms: 1000, loops: 0, seconds: 600, label: 'Lamp', ambient: true }, 'system')
  }
}

// --- badges and the weekly recap -------------------------------------------------------------------------

// (A real robot before the one in a browser: the week's recap belongs on the desk. And one that wants to: a robot
// on do not disturb, or without quirks, leaves it to the others.)
const oneRobot = (wants: (settings: Settings) => boolean) => listRobots('paired').filter((r) => r.online && wants(settingsFor(r.id))).sort((a, b) => Number(Boolean(a.virtual)) - Number(Boolean(b.virtual)))[0] ?? null

export async function tickBadges(): Promise<void> {
  const fresh = newBadges()
  if (!fresh.length || !getSettings().system.cheerBadges) return
  const robot = oneRobot((settings) => settings.quirks.enabled && soundNow(settings).mode !== 'dnd')
  if (!robot || robot.state.mode === 'sleeping') return
  const p = await personalityFor(robot.id)
  const text = speechify(await line(p, 'badge_new', { ...baseVars(p, robot.id), what: fresh[0]!.title, summary: fresh[0]!.how.replace(/^./, (c) => c.toLowerCase()) })).text
  await alert({ kind: 'chatter', text, scroll: fresh[0]!.title, expression: 'excited', chest: 'star', gesture: 'dance', robotId: robot.id }, 'quirk')
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Last week in words: how often you talked, the busiest day, time at the desk. */
export function recapWords(): string | null {
  const c = charts(8)
  const week = c.days.slice(0, 7)
  const talks = week.reduce((n, d) => n + (d.talks ?? 0), 0)
  if (!talks) return null
  const best = [...week].sort((a, b) => (b.talks ?? 0) - (a.talks ?? 0))[0]!
  const dayName = new Date(`${best.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
  const desk = Math.round(week.reduce((n, d) => n + (d.present_s ?? 0), 0) / 3600)
  const parts = [`we talked ${plural(talks, 'time')}`, `${dayName} was the busiest day`]
  if (desk >= 1) parts.push(`you spent about ${plural(desk, 'hour')} at your desk`)
  const timers = week.reduce((n, d) => n + (d.timers ?? 0), 0)
  if (timers) parts.push(`I ran ${plural(timers, 'timer')}`)
  return parts.join(', ').replace(/, ([^,]*)$/, ' and $1')
}

/** Monday morning, the first time somebody is around after eight: how last week went. */
export async function tickRecap(hour: number, weekday: number): Promise<void> {
  if (!getSettings().system.weeklyRecap || weekday !== 1 || hour < 8 || hour > 11 || kvGet('recap-day', '') === today()) return
  const robot = oneRobot((settings) => settings.quirks.enabled && soundNow(settings).mode !== 'dnd')
  if (!robot || robot.state.mode === 'sleeping' || robot.state.present === false) return
  kvSet('recap-day', today())
  const words = recapWords()
  if (!words) return
  const p = await personalityFor(robot.id)
  const text = speechify(await line(p, 'recap', { ...baseVars(p, robot.id), summary: words }), { maxSentences: 4 }).text
  await alert({ kind: 'chatter', text, scroll: 'Last week', expression: 'happy', chest: 'calendar', robotId: robot.id }, 'quirk')
}

/** A robot that crashed and restarted says so once, when somebody is around to hear it. */
export async function tickCrashTold(): Promise<void> {
  if (!getSettings().system.tellProblems) return
  for (const robot of listRobots('paired')) {
    if (!robot.online || robot.state.mode === 'sleeping' || robot.state.present === false) continue
    const settings = settingsFor(robot.id)
    if (!settings.quirks.enabled || soundNow(settings).mode !== 'normal') continue
    const crash = listReports(10, robot.id).find((r) => r.level === 'crash' && Date.now() - Date.parse(r.createdAt) < 12 * 3600_000)
    if (!crash || kvGet(`crash-told:${robot.id}`, 0) >= crash.id) continue
    kvSet(`crash-told:${robot.id}`, crash.id)
    const p = await personalityFor(robot.id)
    const text = speechify(await line(p, 'crash_told', baseVars(p, robot.id))).text
    await alert({ kind: 'chatter', text, scroll: 'I crashed', expression: 'shy', chest: 'warning', robotId: robot.id }, 'quirk')
  }
}

// --- online and offline --------------------------------------------------------------------------------

const wasOnline = new Map<string, boolean>()
export function tickOnline(): void {
  for (const robot of listRobots('paired')) {
    // A virtual robot goes "offline" whenever its browser tab is closed: that is not news.
    if (robot.virtual) continue
    const before = wasOnline.get(robot.id)
    wasOnline.set(robot.id, robot.online)
    if (before === undefined || before === robot.online) continue
    void fireHook('online', robot, { online: robot.online })
    if (!robot.online) {
      report('info', `${robot.name} went offline`, robot.state.rssi ? `Its last Wi-Fi signal was ${robot.state.rssi} dBm.` : null, robot.id)
      tally(robot.id, 'drops')
    }
  }
}

export const clockWords = (at: Date) => spokenTime(at)
