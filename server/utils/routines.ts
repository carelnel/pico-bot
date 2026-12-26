// Commands of your own that do several things: the steps are carried out here, whether somebody said
// the phrase or the command has a time of its own ("good night" at half past ten).
import type { ExpressionKey, GestureKey } from '../../shared/face'
import type { Personality } from '../../shared/personality'
import type { OwnCommand } from '../../shared/settings'
import type { Step } from '../../shared/steps'
import type { Command } from '../../shared/protocol'
import type { ScreenCard } from '../../shared/card'
import type { BanterPlan } from './banter'
import type { PlayOutcome } from './play'
import { zonedDate } from '../../shared/clock'
import { gestureKeys } from '../../shared/face'
import { speechify } from '../../shared/personality'
import { deliveryFor } from '../../shared/settings'
import { describeStep, stepsOf } from '../../shared/steps'
import { understand } from '../../shared/understand'
import { listWords, personalityFor } from './character'
import { kvGet, kvSet } from './db'
import { demoForId, demoKeepsQuiet } from './demo'
import { problem } from './diagnostics'
import { alert, isNight, setSoundMode } from './notify'
import { callOwn } from './own'
import { addReminder, fromWallClock, pendingReminders } from './reminders'
import { closesTalk, known, queueLater, runCommand } from './respond'
import { listRobots } from './robots'
import { getSettings, settingsFor, timeZone } from './settings'
import { isVirtual } from './virtual'

export interface RoutineOutcome {
  say: string
  expression: ExpressionKey
  chest: string
  gesture: GestureKey | 'none'
  /** Commands for the robot once the words are said, with how many seconds after them. */
  then: [number, Command][]
  after?: 'sleep' | 'clock' | 'weather'
  show?: PlayOutcome['show'] | BanterPlan
  /** Something to read on its face, from a step that asked for one of its own facts. */
  card?: ScreenCard
  /** One of the steps needs its speaker or its peace (music, do not disturb): a conversation ends there. */
  closes?: boolean
}

interface RoutineContext {
  robotId: string | null
  /** Whose settings count when it isn't said to a robot. */
  as?: string | null
  p: Personality
  /** The portal's "try a phrase": nothing happens for real. */
  dry?: boolean
}

/** Steps that make it quieter or dimmer: at a set time they come after its words, or it would hush itself. */
const hushing = new Set<Step['do']>(['mode', 'volume', 'dim'])

/** Long enough for the robot to fetch a sentence and say it to the end. */
const talkMs = (say: string) => 6000 + say.length * 70

/** The next time the clock reads "07:00". Null when it has to be a working day and isn't. */
export function nextAt(hhmm: string, workdays: boolean, from: Date): Date | null {
  const [h, m] = hhmm.split(':').map(Number)
  const at = new Date(from.getFullYear(), from.getMonth(), from.getDate(), h, m)
  if (at.getTime() <= from.getTime()) at.setDate(at.getDate() + 1)
  return workdays && [0, 6].includes(at.getDay()) ? null : at
}

/** Carries out one command of your own. With `hushLater`, the steps that quieten it are handed back instead of done. */
export async function runRoutine(command: OwnCommand, ctx: RoutineContext, hushLater?: Step[]): Promise<RoutineOutcome> {
  const { robotId, p, dry } = ctx
  const who = robotId ?? ctx.as ?? null
  const steps = stepsOf(command)
  const out: RoutineOutcome = { say: '', expression: command.expression as ExpressionKey, chest: command.chest, gesture: command.gesture as GestureKey | 'none', then: [] }
  if (dry) return { ...out, say: command.reply.replace(/\{result\}/g, 'the answer') || (steps.length ? '' : 'Done.') }

  /** One of its built-in commands, done without saying so. What went wrong is handed back. */
  const quietly = async (match: Parameters<typeof runCommand>[0]): Promise<string | null> => {
    const r = await runCommand(match, '', { robotId, as: ctx.as, p, dry: false })
    out.then.push(...(r.then ?? []))
    return r.expression === 'confused' ? r.say : null
  }
  const troubles: string[] = []
  const extra: string[] = []
  // The addresses are all called at once: three lamps shouldn't take three times as long to answer.
  const calls = Promise.all(steps.flatMap((s) => (s.do === 'call' && s.url ? [callOwn(s)] : [])))
  for (const s of steps) {
    if (hushLater && hushing.has(s.do)) {
      hushLater.push(s)
      continue
    }
    try {
      const trouble = await step(s)
      if (trouble) troubles.push(trouble)
    } catch (error) {
      problem('own command', error)
      troubles.push('One of the steps didn\'t work.')
    }
  }
  async function step(s: Step): Promise<string | null> {
    switch (s.do) {
      case 'dim': return quietly({ key: 'brightness_set', numbers: [s.level] })
      case 'volume': return quietly({ key: 'volume_set', numbers: [s.level] })
      case 'mode':
        out.closes ||= s.mode === 'dnd' || s.mode === 'visual'
        await setSoundMode(who, s.mode, s.minutes ? s.minutes * 60 : undefined)
        return null
      case 'alarm': {
        // In front of an audience its owner's alarms are left alone, as everywhere else.
        const guests = demoForId(robotId)
        const at = nextAt(s.at, s.workdays, zonedDate(timeZone()))
        if (!at || (guests.on && guests.hide.reminders)) return null
        const due = fromWallClock(at)
        const there = pendingReminders({ robotId, kind: 'alarm' }).some((r) => Math.abs(Date.parse(r.dueAt) - due.getTime()) < 60_000)
        if (!there) addReminder({ robotId, kind: 'alarm', dueAt: due })
        return null
      }
      case 'timer': return robotId ? quietly({ key: 'timer_set', seconds: s.minutes * 60 }) : null
      case 'music':
        out.closes = true
        return quietly({ key: 'music_play', text: s.what })
      // Nothing playing is as good as stopped.
      case 'music_stop':
        await quietly({ key: 'music_stop' })
        return null
      case 'ask': {
        const settings = settingsFor(who)
        const match = understand(s.text, { robotName: settings.ai.robotName, now: zonedDate(timeZone()), clock: Date.now(), known: known(robotId ?? ctx.as ?? null) })?.matches[0]
        if (!match) return `I don't know how to answer "${s.text}".`
        const r = await runCommand(match, s.text, { robotId, as: ctx.as, p, dry: false, heard: s.text })
        out.then.push(...(r.then ?? []))
        out.after ??= r.after
        out.show ??= r.show
        out.card ??= r.card
        out.closes ||= r.closes || closesTalk(match.key)
        extra.push(speechify(r.say, { gestures: gestureKeys, maxSentences: 10 }).text)
        return null
      }
      case 'sleep':
        out.after = 'sleep'
        return null
      case 'call': return null
    }
  }
  const called = await calls
  const result = called.find((c) => c.ok && c.result)?.result ?? ''
  const unreachable = called.some((c) => !c.ok)
  if (unreachable) troubles.push(command.failed || 'That didn\'t work. I couldn\'t reach it.')
  // When calling somewhere is all it does and that failed, "Lights on!" would be untrue.
  const nothingDone = unreachable && steps.every((s) => s.do === 'call') && called.every((c) => !c.ok)
  const own = nothingDone ? '' : command.reply.replace(/\{result\}/g, result || 'nothing').trim()
  out.say = [own, ...extra, ...troubles].filter(Boolean).join(' ') || 'Done.'
  if (troubles.length) Object.assign(out, { expression: 'confused', chest: 'warning', gesture: 'none' })
  return out
}

/** What trying one in the portal shows: its answer, and what else it would do. */
export const routineNote = (command: OwnCommand): string => {
  const steps = stepsOf(command).map(describeStep)
  return steps.length ? `It also ${listWords(steps)}.` : ''
}

/** The robot a command with a time runs on: the one chosen, or the one you have had longest. */
function robotOf(command: OwnCommand) {
  const robots = listRobots('paired')
  return command.robot ? robots.find((r) => r.id === command.robot) : robots.find((r) => !isVirtual(r.id)) ?? robots[0]
}

/** One of your commands whose time has come: the same steps, and its words the way an alert reaches you. */
export async function runScheduled(command: OwnCommand): Promise<void> {
  const robot = robotOf(command)
  if (!robot) return
  const p = await personalityFor(robot.id)
  const later: Step[] = []
  const r = await runRoutine(command, { robotId: robot.id, p }, later)
  const settings = settingsFor(robot.id)
  // Nobody wants "good night" the next morning: what can't be said now isn't kept for later.
  const how = deliveryFor(settings.sound, 'routine', isNight(settings))
  const speaks = robot.online && how !== 'hold' && how !== 'drop' && !demoKeepsQuiet(robot)
  if (speaks) await alert({ kind: 'routine', text: speechify(r.say, { gestures: gestureKeys, maxSentences: 10 }).text, scroll: command.reply || command.phrases[0], expression: r.expression, chest: r.chest, gesture: r.gesture === 'none' ? undefined : r.gesture, robotId: robot.id })
  queueLater(robot.id, r.after === 'sleep' ? [...r.then, [1, { type: 'sleep' }]] : r.then, speaks ? r.say : '')
  // Quieter and darker from here on, once it has had time to finish its sentence.
  if (!later.length) return
  const hush = () => runRoutine({ ...command, reply: '', url: '', steps: later }, { robotId: robot.id, p })
  if (speaks) setTimeout(() => void hush().catch((error) => problem('own command', error)), talkMs(r.say)).unref()
  else await hush()
}

/** Runs every command whose time it is. Each one once a day, also when the server was busy or just restarted. */
export async function tickRoutines(wall = zonedDate(timeZone())): Promise<void> {
  const today = `${wall.getFullYear()}-${wall.getMonth() + 1}-${wall.getDate()}`
  const minutes = wall.getHours() * 60 + wall.getMinutes()
  for (const command of getSettings().own.commands) {
    if (!command.at || !command.days.includes(wall.getDay())) continue
    const [h, m] = command.at.split(':').map(Number)
    const late = minutes - (h! * 60 + m!)
    if (late < 0 || late > 4) continue
    // The time is part of the note: moved to a later hour today, it runs again.
    const key = `routine:${command.id}`
    const note = `${today} ${command.at}`
    if (kvGet<string>(key, '') === note) continue
    kvSet(key, note)
    await runScheduled(command).catch((error) => problem('own command', error))
  }
}
