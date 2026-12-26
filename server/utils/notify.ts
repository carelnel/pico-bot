// Things the robot tells you without being asked: a timer running out, a reminder, a meeting about
// to start, a passing thought. How each one reaches you depends on the sound mode (Sound & alerts in
// the portal): said out loud, said softly, only shown on its face and chest, held until do not
// disturb ends, or dropped.
import { fireHook } from './hooks'
import type { ScreenCard } from '../../shared/card'
import { chestAnimation, chestAnimations, frameBytes, frameDuration } from '../../shared/chest'
import { zonedDate } from '../../shared/clock'
import type { ExpressionKey, GestureKey } from '../../shared/face'
import { framesToHex, marqueeFrames } from '../../shared/marquee'
import type { Command, RobotSummary } from '../../shared/protocol'
import type { AlertKind, Delivery, Settings, SoundMode } from '../../shared/settings'
import { deliveryFor, inSpan } from '../../shared/settings'
import { baseVars, line, personalityFor, voiceFor } from './character'
import { kvGet, kvSet, now, useDb } from './db'
import { getRobot, holdCommand, listRobots, queueCommand, robotsToTell } from './robots'
import { getSettings, timeZone, updateSection, settingsFor, updateBase } from './settings'
import { sketchFor } from './sketch'
import { setCommandAudio, speechForRobot } from './speech'
import { speechify } from '../../shared/personality'
import { demoHolds, demoKeepsQuiet } from './demo'
import { isVirtual } from './virtual'
import type { PhoneNote } from './phone'
import { kindLabel, tellPhone } from './phone'

export interface Alert {
  kind: AlertKind
  /** What it says (or, when only shown, what the portal lists). */
  text: string
  /** A few words to scroll across the chest when it is only shown. Defaults to the text. */
  scroll?: string
  expression?: ExpressionKey
  chest?: string
  gesture?: GestureKey
  /** A drawing on its face while it says it (shared/sketch.ts), for robots that can. */
  card?: ScreenCard
  /** One robot, or every paired robot. */
  robotId?: string | null
  /** Goes off again until someone taps the robot, talks to it or presses Stop (timers and alarms). */
  ring?: boolean
  /** The same for every robot one alarm rings on, so that noticing it on one robot stops it on all. */
  group?: string
  /** Set during a demo, for the people watching: said even though reminders are private there. */
  demoSafe?: boolean
  /** What your phone gets, when that isn't simply the words above. `false`: nothing. */
  phone?: Omit<PhoneNote, 'kind'> | false
}

export interface NotificationRecord {
  id: number
  robotId: string | null
  kind: AlertKind
  text: string
  delivery: Delivery | 'missed'
  createdAt: string
  deliveredAt: string | null
}

/** Whether night mode's hours are running. */
export function isNight(settings: Settings): boolean {
  const { sound } = settings
  return sound.quietEnabled && inSpan(zonedDate(timeZone(settings)), sound.quietFrom, sound.quietTo)
}

/** The mode in force right now: the chosen one, or night mode's when that is quieter. */
export function soundNow(settings: Settings): { mode: SoundMode; night: boolean; muted: boolean; until: string } {
  const { sound } = settings
  const night = isNight(settings)
  const order: SoundMode[] = ['normal', 'soft', 'visual', 'dnd']
  const mode = night && order.indexOf(sound.quietMode) > order.indexOf(sound.mode) ? sound.quietMode : sound.mode
  return { mode, night, muted: sound.muted, until: sound.modeUntil }
}

/** Robots running firmware from before 0.6 don't know the "matrix" command or the quiet "ambient" flag. */
export function modernFirmware(robot: Pick<RobotSummary, 'firmware'>): boolean {
  const v = robot.firmware ?? ''
  if (!/^\d/.test(v)) return true // the simulator
  const [major = 0, minor = 0] = v.split('.').map(Number)
  return major > 0 || minor >= 6
}

/** Firmware 0.8 learnt to keep its settings, update itself, play music, and a handful of new chest drawings. */
export function firmware08(robot: Pick<RobotSummary, 'firmware'>): boolean {
  const v = robot.firmware ?? ''
  if (!/^\d/.test(v)) return true // the simulator
  const [major = 0, minor = 0] = v.split('.').map(Number)
  return major > 0 || minor >= 8
}

/** Firmware 0.9 knows a presence sensor and a volume knob, and can be told their pins. */
export function firmware09(robot: Pick<RobotSummary, 'firmware'>): boolean {
  const v = robot.firmware ?? ''
  if (!/^\d/.test(v)) return true // the simulator
  const [major = 0, minor = 0] = v.split('.').map(Number)
  return major > 0 || minor >= 9
}

/** Firmware 0.15 knows the three touch buttons on the base, and can be told their pins. */
export function firmware015(robot: Pick<RobotSummary, 'firmware'>): boolean {
  const v = robot.firmware ?? ''
  if (!/^\d/.test(v)) return true // the simulator
  const [major = 0, minor = 0] = v.split('.').map(Number)
  return major > 0 || minor >= 15
}

/** A chest drawing for a while. A robot that doesn't have the drawing yet gets it sent as dots. */
export function drawing(robot: Pick<RobotSummary, 'firmware'>, name: string, seconds: number): Command {
  const builtIn = chestAnimations.findIndex((a) => a.key === name)
  if (firmware08(robot) || builtIn < 0 || builtIn < chestAnimations.findIndex((a) => a.key === 'tree') || name === 'startup' || name === 'off') return { type: 'chest', name, seconds }
  const a = chestAnimations[builtIn]!
  const ms = Math.round(a.frames.reduce((n, _, i) => n + frameDuration(a, i), 0) / a.frames.length)
  return { type: 'matrix', frames: framesToHex(a.frames.map(frameBytes)), ms, loops: 0, seconds, label: a.label }
}

/** A chest icon playing for a moment, then words scrolling across: the frames of one "matrix" command. */
export function alertFrames(chest: string, words: string, tickMs = 75): string {
  const icon = chestAnimation(chest, getSettings().chest.custom)
  const frames: number[][] = []
  let total = 0
  for (let i = 0; total < 2200 && frames.length < 60; i++) {
    const ms = frameDuration(icon, i % icon.frames.length)
    const repeats = Math.max(1, Math.round(ms / tickMs))
    for (let k = 0; k < repeats && frames.length < 60; k++) frames.push(frameBytes(icon.frames[i % icon.frames.length]!))
    total += repeats * tickMs
  }
  return framesToHex([...frames, ...marqueeFrames(words)].slice(0, 400))
}

function record(robotId: string | null, a: Alert, delivery: NotificationRecord['delivery'], delivered: boolean): number {
  const result = useDb()
    .prepare('INSERT INTO notifications (robot_id, kind, text, delivery, created_at, delivered_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(robotId, a.kind, a.text.slice(0, 500), delivery, now(), delivered ? now() : null)
  if (Number(result.lastInsertRowid) % 50 === 0) useDb().prepare('DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT 500)').run()
  return Number(result.lastInsertRowid)
}

/** Something that could not be said when it was due (the server was off): kept for "what did I miss?". */
export function noteMissed(robotId: string | null, kind: AlertKind, text: string): void {
  record(robotId, { kind, text }, 'missed', false)
}

/** Sends one alert to one robot in the way that was decided. */
async function deliver(robot: RobotSummary, a: Alert, how: 'speak' | 'soft' | 'visual', source: 'system' | 'quirk' = 'system'): Promise<void> {
  const { sound } = settingsFor(robot.id)
  const expression = a.expression ?? 'happy'
  const chest = a.chest ?? 'notification'
  const card = sketchFor(robot.id, a.card)
  if (how === 'visual') {
    if (card) queueCommand(robot.id, { type: 'text', text: card.lines.join(' '), seconds: 14, card }, source)
    else queueCommand(robot.id, { type: 'expression', name: expression, seconds: 14 }, source)
    if (sound.scrollText && modernFirmware(robot)) {
      queueCommand(robot.id, { type: 'matrix', frames: alertFrames(chest, a.scroll ?? a.text), ms: 75, loops: 2, label: `"${(a.scroll ?? a.text).slice(0, 40)}"` }, source)
    } else {
      queueCommand(robot.id, { type: 'chest', name: chest, seconds: 14 }, source)
    }
    if (a.gesture && a.gesture !== 'none') queueCommand(robot.id, { type: 'gesture', name: a.gesture }, source)
    return
  }
  const command = queueCommand(robot.id, { type: 'say', text: a.text.slice(0, 1000), expression, chest, gesture: a.gesture, ...(card ? { card } : {}) }, source)
  // The robot is not handed it before its voice is made (it checks in every two seconds).
  const release = holdCommand(command.id)
  try {
    const voice = await voiceFor(robot.id)
    setCommandAudio(command.id, await speechForRobot(a.text, voice, 16000, { gain: how === 'soft' ? sound.softVolume / 100 : 1, chime: how === 'soft' && sound.alertChime === 'ding' ? 'soft' : sound.alertChime, tune: a.kind === 'alarm' || a.kind === 'timer' ? sound.alarmTune : undefined }))
  } catch {
    // No speech service: the robot still shows the look.
  } finally {
    release()
  }
}

// --- ringing ----------------------------------------------------------------------------------------
// Timers and alarms go off again every half minute until someone shows they noticed.

// `group` is shared by the robots one house-wide alarm is ringing on: noticed on one, it stops on all.
const ringing = new Map<string, { alert: Alert; left: number; nextAt: number; rung: number; group: string }>()
let ringGroups = 0
const RING_EVERY_MS = 30_000

export function isRinging(robotId: string): boolean {
  return ringing.has(robotId)
}

/** Someone tapped the robot, talked to it or pressed Stop: whatever was ringing stops. */
export function acknowledge(robotId: string): boolean {
  const ring = ringing.get(robotId)
  if (!ring) return false
  for (const [id, other] of ringing) if (other.group === ring.group) ringing.delete(id)
  return true
}

export async function tickRinging(): Promise<void> {
  for (const [robotId, ring] of ringing) {
    if (Date.now() < ring.nextAt) continue
    ring.left -= 1
    ring.rung += 1
    ring.nextAt = Date.now() + RING_EVERY_MS
    if (ring.left <= 0) ringing.delete(robotId)
    // Nobody came: it looks more put out every time, and ends up cross with its arms going.
    const looks = [{ expression: 'surprised', gesture: 'wave' }, { expression: 'scared', gesture: 'flap' }, { expression: 'angry', gesture: 'cheer' }] as const
    const look = looks[Math.min(ring.rung - 1, looks.length - 1)]!
    ring.alert = { ...ring.alert, expression: look.expression, gesture: look.gesture }
    const robot = safeRobot(robotId)
    if (!robot?.online) continue
    const settings = settingsFor(robotId)
    if (demoHolds(robot, ring.alert.kind, ring.alert.demoSafe, settings)) continue
    const how = deliveryFor(settings.sound, ring.alert.kind, isNight(settings))
    if (how === 'speak' || how === 'soft' || how === 'visual') await deliver(robot, ring.alert, how).catch((error) => console.error('[alert]', error))
  }
}

function safeRobot(id: string): RobotSummary | undefined {
  try {
    return getRobot(id)
  } catch {
    return undefined
  }
}

/** An alert in the words of a notification: what it is about on top, what the robot says below. */
function forPhone(a: Alert): Omit<PhoneNote, 'kind'> {
  const short = a.scroll && !a.text.startsWith(a.scroll) ? a.scroll : kindLabel(a.kind)
  return { key: a.group ?? `${a.kind}|${a.scroll ?? a.text}`, title: short, body: a.text }
}

/**
 * What happens to an alert on one robot right now: said, said softly, only shown, kept for later
 * ("hold": do not disturb or a demo; "missed": it is switched off) or dropped.
 */
export function alertOutcome(robot: RobotSummary, a: Pick<Alert, 'kind' | 'demoSafe'>): Delivery | 'missed' {
  // Each robot in its own way: one says it out loud, the one in the bedroom only shows it.
  const settings = settingsFor(robot.id)
  const how = deliveryFor(settings.sound, a.kind, isNight(settings))
  if (how === 'drop' || how === 'hold') return how
  // In front of an audience your reminders, calendar and messages wait until the demo is over.
  if (demoHolds(robot, a.kind, a.demoSafe, settings)) return 'hold'
  // A robot that is switched off can't tell you: it keeps it for "what did I miss?".
  return robot.online ? how : 'missed'
}

/** Tells one robot, or every paired robot, something: in the way the sound mode says. */
export async function alert(a: Alert, source: 'system' | 'quirk' = 'system'): Promise<Delivery[]> {
  if (a.phone !== false && !(a.robotId && isVirtual(a.robotId))) tellPhone({ kind: a.kind, ...(a.phone ?? forPhone(a)) })
  // (What is told to the robot in the browser alone is somebody trying things out: other systems are not told.)
  if (!(a.robotId && isVirtual(a.robotId))) void fireHook('alert', null, { kind: a.kind, text: a.text, robotId: a.robotId ?? null })
  const robots = a.robotId ? [safeRobot(a.robotId)].filter((r): r is RobotSummary => Boolean(r)) : robotsToTell()
  const out: Delivery[] = []
  const group = a.group ?? `alert-${++ringGroups}`
  let wanted = false
  for (const robot of robots) {
    const settings = settingsFor(robot.id)
    const how = alertOutcome(robot, a)
    if (how === 'drop') {
      out.push('drop')
      continue
    }
    if (how === 'hold' || how === 'missed') {
      if (a.kind !== 'chatter' && a.kind !== 'chime') record(robot.id, a, how, false)
      out.push('hold')
      continue
    }
    record(robot.id, a, how, true)
    out.push(how)
    await deliver(robot, a, how, source).catch((error) => console.error('[alert]', error))
    if (a.ring && settings.sound.repeatUrgent > 0) ringing.set(robot.id, { alert: a, left: settings.sound.repeatUrgent, nextAt: Date.now() + RING_EVERY_MS, rung: 0, group })
  }
  if (!robots.length) {
    const settings = settingsFor(null)
    wanted = deliveryFor(settings.sound, a.kind, isNight(settings)) !== 'drop'
  }
  if (wanted && a.kind !== 'chatter' && a.kind !== 'chime') record(null, a, 'missed', false)
  return out
}

// --- what was held back -----------------------------------------------------------------------------

interface Row { id: number; robot_id: string | null; kind: AlertKind; text: string; delivery: NotificationRecord['delivery']; created_at: string; delivered_at: string | null }
const toRecord = (r: Row): NotificationRecord => ({ id: r.id, robotId: r.robot_id, kind: r.kind, text: r.text, delivery: r.delivery, createdAt: r.created_at, deliveredAt: r.delivered_at })

export function recentNotifications(limit = 40): NotificationRecord[] {
  return (useDb().prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT ?').all(limit) as unknown as Row[]).map(toRecord)
}

/** What this robot hasn't told you yet: held by do not disturb, or it was off, in the last day. */
export function heldFor(robotId: string | null): NotificationRecord[] {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString()
  const rows = useDb().prepare('SELECT * FROM notifications WHERE delivered_at IS NULL AND created_at >= ? ORDER BY id').all(since) as unknown as Row[]
  return rows.map(toRecord).filter((n) => !robotId || n.robotId === null || n.robotId === robotId)
}

/** What it only showed (visual mode, muted) since you last asked, plus what it held: for "what did I miss?". */
export function missedFor(robotId: string | null): NotificationRecord[] {
  const seen = kvGet<string>(`seen:${robotId ?? 'portal'}`, new Date(Date.now() - 12 * 3600_000).toISOString())
  const since = new Date(Math.max(Date.parse(seen), Date.now() - 24 * 3600_000)).toISOString()
  const rows = useDb().prepare("SELECT * FROM notifications WHERE created_at >= ? AND (delivered_at IS NULL OR delivery = 'visual') AND kind NOT IN ('chatter', 'chime') ORDER BY id").all(since) as unknown as Row[]
  return rows.map(toRecord).filter((n) => !robotId || n.robotId === null || n.robotId === robotId)
}

export function markTold(records: NotificationRecord[], robotId: string | null): void {
  const mark = useDb().prepare('UPDATE notifications SET delivered_at = COALESCE(delivered_at, ?) WHERE id = ?')
  for (const n of records) mark.run(now(), n.id)
  kvSet(`seen:${robotId ?? 'portal'}`, now())
}

/** "A reminder: call mum. And your pasta timer finished." */
export function missedSentence(records: NotificationRecord[]): string {
  const texts = [...new Set(records.map((n) => n.text.trim().replace(/[.!?]+$/, '')))].slice(0, 6)
  return texts.map((t, i) => (i === 0 ? t : t.replace(/^./, (c) => c.toUpperCase()))).join('. ') + (texts.length ? '.' : '')
}

/** Do not disturb ended, or a robot is back on: each one says what it was holding (when "catch up" is on), in one go. */
export async function flushHeld(): Promise<void> {
  for (const robot of listRobots('paired')) {
    const settings = settingsFor(robot.id)
    if (soundNow(settings).mode === 'dnd') continue
    const held = heldFor(robot.id).filter((n) => (n.delivery === 'hold' || n.delivery === 'missed') && n.robotId === robot.id)
    if (!held.length || !robot.online || demoKeepsQuiet(robot, settings)) continue
    markTold(held, robot.id)
    if (!settings.sound.catchUp) continue
    const p = await personalityFor(robot.id)
    const text = speechify(await line(p, 'missed', { ...baseVars(p, robot.id), missed: missedSentence(held) }), { maxSentences: 8 }).text
    await alert({ kind: 'reminder', text, scroll: `${held.length} missed`, expression: 'happy', chest: 'notification', robotId: robot.id, phone: false })
  }
}

/** Changes a robot's sound mode (every robot's, without one), for a while or until changed back. Leaving do not disturb tells what was held. */
export async function setSoundMode(robotId: string | null, mode: SoundMode, forSeconds?: number): Promise<void> {
  updateSection('sound', { mode, modeUntil: forSeconds ? new Date(Date.now() + forSeconds * 1000).toISOString() : '' }, robotId)
  if (mode !== 'dnd') await flushHeld()
}

/** Called every few seconds: ends a "for an hour" mode on time, and tells what was held once that's allowed. */
export async function tickSound(): Promise<void> {
  const over = (robotId: string | null) => {
    const { modeUntil } = settingsFor(robotId).sound
    return Boolean(modeUntil) && Date.parse(modeUntil) <= Date.now()
  }
  // (The starting point first: when the mode was set for every robot at once, that is where it is kept.)
  if (over(null)) updateBase('sound', { mode: 'normal', modeUntil: '' })
  for (const robot of listRobots('paired')) if (over(robot.id)) updateSection('sound', { mode: 'normal', modeUntil: '' }, robot.id)
  await flushHeld()
}
