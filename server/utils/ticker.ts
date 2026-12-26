// The stopwatch, timers and focus sessions on a robot's face (shared/ticker.ts). Once a second this
// looks at what is running for each robot and tells it only when that changed: something started,
// stopped, was put on hold, or something else is up now. So it does not matter how a timer came to
// be (by voice, a button, the portal, the AI), and the robot counts by itself in between.
import type { Command, RobotSummary } from '../../shared/protocol'
import type { TickerCard, TickerKind } from '../../shared/ticker'
import { TICKER_MOMENT, tickerLabel } from '../../shared/ticker'
import { focusFor } from './day'
import { kvGet } from './db'
import { musicTimer } from './music'
import { pendingReminders } from './reminders'
import { listRobots, queueCommand } from './robots'
import { settingsFor } from './settings'
import { hasSketches } from './sketch'

export const stopwatchKey = (robotId: string | null) => `stopwatch:${robotId ?? 'portal'}`
/** A stopwatch nobody stopped is off its face after four days (the board's own clock can't count much further). */
const FORGOTTEN_MS = 4 * 86_400_000

/** Can this robot show them? (It says so when it starts up.) */
export const hasTicker = (robot: Pick<RobotSummary, 'capabilities'> | null | undefined): boolean => Boolean(robot?.capabilities?.ticker)

/** What somebody last asked about ("how long is left?"): that counts as just started. */
const asked = new Map<string, { kind: TickerKind; at: number }>()

interface Running { card: TickerCard; began: number; started: number }

/** What is running for a robot and belongs on its face: of several, the one that was started last; of timers, the one that ends first. */
export function runningFor(robotId: string, now = Date.now()): Running | null {
  const all: Running[] = []
  const since = kvGet<number | null>(stopwatchKey(robotId), null)
  if (since && now - since < FORGOTTEN_MS) all.push({ card: { kind: 'stopwatch', label: '', total: 0 }, began: since, started: since })
  const timers = pendingReminders({ robotId, kind: 'timer' }).filter((t) => Date.parse(t.dueAt) > now)
  const timer = timers[0]
  if (timer) {
    const ends = Date.parse(timer.dueAt)
    // (A snoozed timer has no length of its own: from when it was made until it ends.)
    const total = Math.max(1, timer.seconds ?? Math.round((ends - Date.parse(timer.createdAt)) / 1000))
    const more = timers.length > 1 ? `+${timers.length - 1}` : ''
    const name = tickerLabel(timer.text)
    all.push({ card: { kind: 'timer', label: [more && name ? tickerLabel(timer.text.slice(0, 8)) : name, more].filter(Boolean).join(' '), total }, began: ends - total * 1000, started: Math.max(...timers.map((t) => Date.parse(t.createdAt))) })
  }
  const focus = focusFor(robotId)
  if (focus) {
    const paused = focus.pausedLeft !== undefined
    const ends = paused ? now + focus.pausedLeft! * 1000 : Date.parse(focus.endsAt)
    const total = focus.phase === 'focus' ? focus.seconds : focus.breakSeconds ?? Math.max(1, Math.ceil((ends - now) / 1000))
    const label = focus.phase === 'break' ? 'BREAK' : (focus.rounds ?? 1) > 1 ? `ROUND ${focus.round ?? 1}/${focus.rounds}` : 'FOCUS'
    if (ends > now) all.push({ card: { kind: focus.phase, label, total, ...(paused ? { paused } : {}) }, began: ends - total * 1000, started: focus.started ?? 0 })
  }
  const ask = asked.get(robotId)
  // Music that stops by itself: only for a moment when that is said or asked about. It is there to
  // fall asleep with, so its face goes dark again.
  const music = musicTimer(robotId)
  if (music) {
    const since = Math.max(music.asked, ask?.kind === 'music' ? ask.at : 0)
    if (music.ends > now && now - since < TICKER_MOMENT * 1000) all.push({ card: { kind: 'music', label: 'MUSIC', total: Math.round((music.ends - music.asked) / 1000) }, began: music.asked, started: since })
  }
  const when = (r: Running) => (ask?.kind === r.card.kind || (ask?.kind === 'focus' && r.card.kind === 'break') ? Math.max(ask.at, r.started) : r.started)
  return all.sort((a, b) => when(b) - when(a))[0] ?? null
}

/** What each robot was last told, '' for nothing. */
const told = new Map<string, string>()

/** Somebody asked how long is left (or the robot just started): what is running is put on its face again. */
export function showTicker(robotId: string | null, kind?: TickerKind): void {
  if (!robotId) return
  told.delete(robotId)
  if (kind) asked.set(robotId, { kind, at: Date.now() })
}

export function tickTickers(): void {
  for (const robot of listRobots('paired')) {
    if (!hasTicker(robot)) continue
    // Out of reach: it is told again when it is back (it may have been switched off meanwhile).
    if (!robot.online) {
      told.delete(robot.id)
      continue
    }
    const mode = settingsFor(robot.id).face.ticker
    const found = mode === 'off' ? null : runningFor(robot.id)
    const run = found?.card.kind === 'music' && !hasSketches(robot) ? null : found
    const { card, began } = run ?? {}
    // (On hold, the moment it "began" moves along with the clock; the place where it stands does not.)
    const key = card ? JSON.stringify([mode, card, card.paused ? Math.round((Date.now() - began!) / 1000) : began]) : ''
    const had = told.get(robot.id)
    if (had === key) continue
    told.set(robot.id, key)
    if (card) queueCommand(robot.id, { type: 'ticker', on: true, ...card, began, ...(card.paused ? { at: Date.now() - began! } : {}), ...(mode === 'moment' || card.kind === 'music' ? { seconds: TICKER_MOMENT } : {}), ambient: true }, 'system')
    else if (had || robot.state.expression === 'ticker') queueCommand(robot.id, { type: 'ticker', on: false, ambient: true }, 'system')
  }
}

const shown = new Map<string, { card: TickerCard; began: number }>()

/** On its way to the robot: `at` is how long it has been running at this very moment, and the portal remembers what it shows. */
export function deliverTicker(robotId: string, c: Command): Command {
  if (c.type !== 'ticker') return c
  if (!c.on) {
    shown.delete(robotId)
    return c
  }
  const { began, ...rest } = c
  const at = c.paused ? c.at ?? 0 : began ? Math.max(0, Date.now() - began) : 0
  const { kind = 'timer', label = '', total = 0, from, down, paused } = c
  const mine = { card: { kind, label, total, from, down, paused }, began: Date.now() - at }
  // Counting and breathing cover a timer only for as long as they take.
  const under = kind === 'count' || kind === 'breathe' ? shown.get(robotId) : undefined
  shown.set(robotId, mine)
  if (under) setTimeout(() => shown.get(robotId) === mine && shown.set(robotId, under), total * 1000).unref?.()
  return { ...rest, at }
}

export const tickerOn = (robotId: string) => shown.get(robotId)
