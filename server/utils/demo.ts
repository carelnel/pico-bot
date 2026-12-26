// Demo mode on the server: whether a robot is being shown to other people right now, what it keeps
// to itself while it is, and the show it plays. The rules themselves are data in shared/demo.ts.
//
// A robot is "in a demo" when the switch on the Demo page is on, or (when that is allowed) while it
// checks in through the away address: at the office, it is among other people by definition.
import type { Hidden, ShowScore } from '../../shared/demo'
import { buildShow, demoSwitchedOn, privateAlerts, showProblem } from '../../shared/demo'
import type { Command, CommandRecord, RobotSummary } from '../../shared/protocol'
import type { AlertKind, Settings } from '../../shared/settings'
import type { HouseSettings } from '../../shared/robotSettings'
import { kvGet, kvSet, now, useDb } from './db'
import { guestAsking, guestSince } from './guests'
import { getRobot, listRobots, queueCommand } from './robots'
import { getSettings, updateSection } from './settings'

export interface DemoState {
  on: boolean
  /** Why: the switch, because the robot is away from home, or because somebody with a guest link is typing to it. */
  why: 'switch' | 'away' | 'guest' | null
  /** What it keeps private; all false when no demo is on. */
  hide: Hidden
  /** When this demo began for this robot (an ISO time), or ''. */
  since: string
}

const nothingHidden: Hidden = { calendar: false, reminders: false, lists: false, memory: false, messages: false }
const allHidden: Hidden = { calendar: true, reminders: true, lists: true, memory: true, messages: true }
type RobotLike = Pick<RobotSummary, 'id' | 'state'>

/** A demo from start to end, per robot: what was said and set in between can be tidied away afterwards. */
export interface DemoRun { since: string; ended: string | null; why: 'switch' | 'away' }
const runKey = (robotId: string) => `demo-run:${robotId}`
export const demoRun = (robotId: string) => kvGet<DemoRun | null>(runKey(robotId), null)

function whyFor(robot: RobotLike | null | undefined, settings: HouseSettings): DemoRun['why'] | null {
  if (demoSwitchedOn(settings.demo)) return 'switch'
  if (settings.demo.whenAway && robot?.state?.link === 'away') return 'away'
  return null
}

/** Whether this robot is in a demo. Without a robot (the portal's own chat box) only the switch counts. */
export function demoFor(robot: RobotLike | null | undefined, settings: HouseSettings = getSettings()): DemoState {
  // Answering a guest is like having an audience, whatever the Demo page says.
  const guest = guestAsking()
  if (guest) return { on: true, why: 'guest', hide: guest.day ? nothingHidden : allHidden, since: robot ? guestSince(robot.id) : '' }
  const why = whyFor(robot, settings)
  if (!why) return { on: false, why: null, hide: nothingHidden, since: '' }
  const run = robot ? demoRun(robot.id) : null
  return { on: true, why, hide: settings.demo.hide, since: run && !run.ended ? run.since : '' }
}

export function demoForId(robotId: string | null | undefined, settings: HouseSettings = getSettings()): DemoState {
  if (!robotId) return demoFor(null, settings)
  try {
    return demoFor(getRobot(robotId), settings)
  } catch {
    return demoFor(null, settings)
  }
}

/** Is any robot in a demo? (The server puts off updating itself while one is.) */
export function anyDemo(settings: HouseSettings = getSettings()): boolean {
  return demoSwitchedOn(settings.demo) || listRobots('paired').some((r) => r.online && demoFor(r, settings).on)
}

/**
 * Called on every check-in, with the robot as it is now: opens a run when its demo begins and
 * closes it when it ends. Returns 'began' or 'ended' on the check-in where that happened.
 */
export function noteDemo(robot: RobotLike, settings: HouseSettings = getSettings()): 'began' | 'ended' | null {
  const why = whyFor(robot, settings)
  const run = demoRun(robot.id)
  const open = Boolean(run && !run.ended)
  if (why && !open) {
    kvSet(runKey(robot.id), { since: now(), ended: null, why } satisfies DemoRun)
    return 'began'
  }
  if (!why && open) {
    kvSet(runKey(robot.id), { ...run!, ended: now() })
    // What the room said is not the owner's day: the diary starts again after it.
    const newest = useDb().prepare('SELECT MAX(id) AS id FROM conversations WHERE robot_id = ?').get(robot.id) as { id: number | null }
    if (settings.demo.hide.memory && newest.id) kvSet(`diary-mark:${robot.id}`, newest.id)
    return 'ended'
  }
  return null
}

/** Should this alert wait until the demo is over? `fresh`: it comes from something set during the demo itself. */
export function demoHolds(robot: RobotLike, kind: AlertKind, fresh = false, settings: HouseSettings = getSettings()): boolean {
  if (fresh) return false
  const demo = demoFor(robot, settings)
  const group = privateAlerts[kind]
  return demo.on && Boolean(group && demo.hide[group])
}

/**
 * What a robot holds back is told once the demo is over. A robot that is still away from home keeps
 * it a little longer: a demo that ended by the clock, in the middle of the office, should not be
 * followed by your reminders read out loud.
 */
export function demoKeepsQuiet(robot: RobotLike, settings: HouseSettings = getSettings()): boolean {
  if (demoFor(robot, settings).on) return true
  const run = demoRun(robot.id)
  return robot.state?.link === 'away' && Boolean(run?.ended) && Date.now() - Date.parse(run!.ended!) < 24 * 3600_000
}

/** Was this made during the robot's current demo? (A reminder set for the audience may ring for them.) */
export function madeInDemo(robot: RobotLike, createdAt: string, settings: HouseSettings = getSettings()): boolean {
  const demo = demoFor(robot, settings)
  return demo.on && Boolean(demo.since) && Date.parse(createdAt) >= Date.parse(demo.since) - 1000
}

/** When a robot last checked in through the away address (ms), for "have you rehearsed this?". */
export const awaySeen = (robotId: string) => kvGet<number | null>(`away-seen:${robotId}`, null)
export function noteAway(robotId: string, link: string): void {
  if (link !== 'away') return
  const seen = awaySeen(robotId)
  if (!seen || Date.now() - seen > 60_000) kvSet(`away-seen:${robotId}`, Date.now())
}

// --- the switch ---------------------------------------------------------------------------------

export function startDemo(hours?: number): Settings['demo'] {
  const until = hours && hours > 0 ? new Date(Date.now() + hours * 3600_000).toISOString() : ''
  return updateSection('demo', { on: true, until }).demo
}

export function stopDemo(): Settings['demo'] {
  return updateSection('demo', { on: false, until: '' }).demo
}

/** Called every few seconds: a demo with an end time switches itself off. */
export function tickDemo(): void {
  const { demo } = getSettings()
  if (demo.on && demo.until && Date.parse(demo.until) <= Date.now()) stopDemo()
  // A demo that was switched off while a robot was out of reach ends then, not whenever that robot
  // next checks in: what its owner says to it first, back home, is not "what the room said".
  // (A robot that went quiet while away is still away until it shows up at home.)
  const settings = getSettings()
  for (const robot of listRobots('paired')) if (!robot.online && demoRun(robot.id) && !demoRun(robot.id)!.ended) noteDemo(robot, settings)
}

// --- the show -----------------------------------------------------------------------------------

/** The show as set up on the Demo page. */
export function showScore(settings: HouseSettings = getSettings(), clockFace = ''): ShowScore {
  const { demo } = settings
  return buildShow({ acts: demo.acts, greeting: demo.greeting, message: demo.message, farewell: demo.farewell, picture: demo.picture, clockFace })
}

/** Whether a robot's firmware can play the show by itself (it says so when it starts up). */
export const canShow = (robot: Pick<RobotSummary, 'capabilities'>): boolean => Boolean(robot.capabilities?.show)

/** The command that starts the show: all of it, or one act. */
export function showCommand(act?: string): Command {
  // One act is played from the full list, so an act that is switched off for the show can still be tried.
  const settings = getSettings()
  const score = act ? buildShow({ acts: [act], greeting: settings.demo.greeting, message: settings.demo.message, farewell: settings.demo.farewell, picture: settings.demo.picture }) : showScore(settings)
  if (!score.length) throw createError({ statusCode: 400, statusMessage: 'There is no act called that.' })
  const problem = showProblem(score)
  if (problem) throw createError({ statusCode: 500, statusMessage: `The show can't be played: ${problem}.` })
  return { type: 'show', ...(act ? { act } : {}), score }
}

/** Starts the show on a robot. */
export function playShow(robotId: string, act?: string, source: CommandRecord['source'] = 'portal'): CommandRecord {
  const robot = getRobot(robotId)
  if (!canShow(robot)) throw createError({ statusCode: 409, statusMessage: `${robot.name} needs newer firmware before it can play the show. Update it on its own page.` })
  return queueCommand(robotId, showCommand(act), source)
}

/** Stops the show on a robot. (Named apart from stopShow in perform.ts, which ends a story or a stretch.) */
export function stopDemoShow(robotId: string, source: CommandRecord['source'] = 'portal'): CommandRecord {
  return queueCommand(robotId, { type: 'show_stop' }, source)
}

// --- tidying up afterwards ----------------------------------------------------------------------

export interface DemoLeftovers { robotId: string; since: string; ended: string | null; conversations: number; reminders: number }

/** What the last demo left behind on a robot: the room's conversations, and reminders or timers it set. */
export function demoLeftovers(robotId: string): DemoLeftovers | null {
  const run = demoRun(robotId)
  if (!run) return null
  const to = run.ended ?? now()
  const count = (sql: string, ...args: (string | number)[]) => (useDb().prepare(sql).get(...args) as { n: number }).n
  return {
    robotId,
    since: run.since,
    ended: run.ended,
    conversations: count('SELECT COUNT(*) AS n FROM conversations WHERE robot_id = ? AND created_at >= ? AND created_at <= ?', robotId, run.since, to),
    reminders: count("SELECT COUNT(*) AS n FROM reminders WHERE (robot_id = ? OR robot_id IS NULL) AND status = 'pending' AND created_at >= ? AND created_at <= ?", robotId, run.since, to),
  }
}

/** Removes them: the audience's words don't stay in the history, and nothing they set goes off later. */
export function tidyDemo(robotId: string): { conversations: number; reminders: number } {
  const run = demoRun(robotId)
  if (!run) return { conversations: 0, reminders: 0 }
  const to = run.ended ?? now()
  const talk = useDb().prepare('DELETE FROM conversations WHERE robot_id = ? AND created_at >= ? AND created_at <= ?').run(robotId, run.since, to)
  const set = useDb().prepare("UPDATE reminders SET status = 'cancelled' WHERE (robot_id = ? OR robot_id IS NULL) AND status = 'pending' AND created_at >= ? AND created_at <= ?").run(robotId, run.since, to)
  return { conversations: Number(talk.changes), reminders: Number(set.changes) }
}
