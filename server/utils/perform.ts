// A show: something the robot performs in steps, each with its own words, face, arms and chest
// drawing. Stories are told this way, and so is the stretch it leads on a break.
//
// The robot plays a sentence without looking up, so the server hands it one step at a time: when the
// robot reports a step done, the next one goes out with its voice already made. While a show is on,
// the robot is asked to check in more often, so the pause between steps is a breath, not two seconds.
//
// Stopping the robot (the talk button, a touch, the knob) pauses the show where it was; "carry on"
// picks it up again from the step that was cut short.
import type { ExpressionKey, GestureKey } from '../../shared/face'
import { banterOnDone, banterOnHeartbeat, bantering, stopBanter } from './banter'
import { useDb } from './db'
import { voiceFor } from './character'
import { soundNow } from './notify'
import { queueCommand } from './robots'
import { settingsFor } from './settings'
import { setCommandAudio, speechForRobot } from './speech'

export interface Step {
  say: string
  face?: ExpressionKey
  arms?: GestureKey
  /** The chest drawing while it speaks ('' for the usual talking lights). */
  show?: string
  /** Where to put its arms for this step, in degrees. */
  servo?: { left?: number; right?: number }
  /** A wait after this step, before the next one. */
  holdMs?: number
}

export interface ShowPlan {
  kind: 'story' | 'stretch'
  title: string
  steps: Step[]
  /** What happens once it is over. */
  after?: 'sleep'
}

type Clip = { id: string; bytes: number; sampleRate: number } | null

/** How long a check-in waits for a step's voice before it answers without the step. */
const VOICE_WAIT_MS = 1500

interface Show extends ShowPlan {
  robotId: string
  /** The step that goes out next. */
  at: number
  /** What it is waiting for: the robot to finish its spoken reply, a command to be done, or nothing yet. */
  waiting: 'reply' | number | null
  /** Not before this moment (a step's hold). */
  readyAt: number
  clips: Map<number, Promise<Clip>>
  /** The steps whose voice is made (or could not be made). */
  voiced: Set<number>
  touched: number
  /** Set while a step is being handed over, so two check-ins can't send it twice. */
  busy: boolean
}

const shows = new Map<string, Show>()
/** A show that was stopped part way, kept for a while so it can be carried on. */
const paused = new Map<string, { plan: ShowPlan; at: number; when: number }>()

const STALE_MS = 3 * 60_000
const RESUME_MS = 15 * 60_000
/** How often a robot checks in while a show is on (ms). */
export const SHOW_POLL_MS = 150

function current(robotId: string): Show | null {
  const show = shows.get(robotId)
  if (!show) return null
  if (Date.now() - show.touched > STALE_MS) {
    // The robot went away in the middle (switched off, out of Wi-Fi): the show is over.
    shows.delete(robotId)
    return null
  }
  return show
}

/** In a show, or in a chat with another robot. */
export const performing = (robotId: string): boolean => current(robotId) !== null || bantering(robotId)

/** What is on, for the portal: its title and how far along it is. */
export function showFor(robotId: string): { kind: string; title: string; step: number; steps: number } | null {
  const show = current(robotId)
  return show ? { kind: show.kind, title: show.title, step: Math.min(show.at, show.steps.length), steps: show.steps.length } : null
}

/** A show that was stopped and can still be carried on. */
export function pausedShow(robotId: string): { title: string; kind: string; left: number } | null {
  const p = paused.get(robotId)
  if (!p || Date.now() - p.when > RESUME_MS) return null
  return { title: p.plan.title, kind: p.plan.kind, left: p.plan.steps.length - p.at }
}

/** Night mode and the soft sound mode turn a show down, like everything else the robot says. */
function gainNow(robotId: string): number {
  const settings = settingsFor(robotId)
  const now = soundNow(settings)
  return now.mode === 'soft' || now.night ? settings.sound.softVolume / 100 : 1
}

function voice(show: Show, index: number): Promise<Clip> {
  let clip = show.clips.get(index)
  if (!clip) {
    const step = show.steps[index]
    clip = (step
      ? voiceFor(show.robotId).then((v) => speechForRobot(step.say, v, 16000, { gain: gainNow(show.robotId), chime: 'off' })).catch(() => null)
      : Promise.resolve(null)
    ).finally(() => show.voiced.add(index))
    show.clips.set(index, clip)
  }
  return clip
}

/**
 * Starts a show on a robot. `after` says what it follows: the robot's spoken reply to someone (the
 * first step goes out when the robot is idle again), a command that is already waiting for it (the
 * first step goes out when that one is done), or nothing (it starts at the next check-in).
 */
export function startShow(robotId: string, plan: ShowPlan, after: 'reply' | number | null = null, from = 0): void {
  stopBanter(robotId)
  paused.delete(robotId)
  if (from >= plan.steps.length) return
  const show: Show = { ...plan, robotId, at: from, waiting: after, readyAt: 0, clips: new Map(), voiced: new Set(), touched: Date.now(), busy: false }
  shows.set(robotId, show)
  // The first voice is made while the robot is still saying what came before.
  void voice(show, from)
}

/** Carries on a show that was stopped, from the step that was cut short. Null when there is none. */
export function resumeShow(robotId: string, after: 'reply' | number | null = null): ShowPlan | null {
  const p = paused.get(robotId)
  if (!p || Date.now() - p.when > RESUME_MS) return null
  startShow(robotId, p.plan, after, p.at)
  return p.plan
}

/**
 * Ends the show on a robot. With `keep`, it can be carried on later from the step it had reached
 * (`back` steps earlier when the step that was playing was cut off).
 * A chat with another robot ends for both, and can't be carried on.
 */
export function stopShow(robotId: string, keep = true, back = 1): boolean {
  const chatted = stopBanter(robotId)
  const show = shows.get(robotId)
  if (!show) return chatted
  shows.delete(robotId)
  // A step that was queued but not picked up yet is taken back.
  if (typeof show.waiting === 'number') {
    useDb().prepare("UPDATE commands SET status = 'expired', error = 'The show was stopped' WHERE id = ? AND robot_id = ? AND status = 'queued'").run(show.waiting, robotId)
  }
  const at = Math.max(0, show.at - back)
  if (keep && at < show.steps.length) paused.set(robotId, { plan: { kind: show.kind, title: show.title, steps: show.steps, after: show.after }, at, when: Date.now() })
  return true
}

async function next(show: Show): Promise<void> {
  if (show.busy) return
  show.busy = true
  try {
    const index = show.at
    const step = show.steps[index]
    if (!step) {
      shows.delete(show.robotId)
      if (show.after === 'sleep') queueCommand(show.robotId, { type: 'sleep' }, 'system')
      return
    }
    const clip = await voice(show, index)
    // Stopped while its voice was being made.
    if (shows.get(show.robotId) !== show) return
    if (step.servo) queueCommand(show.robotId, { type: 'servo', ...step.servo }, 'system')
    const say = queueCommand(
      show.robotId,
      { type: 'say', text: step.say.slice(0, 1000), expression: step.face ?? 'neutral', gesture: step.arms && step.arms !== 'none' ? step.arms : undefined, ...(step.show ? { show: step.show } : {}) },
      'system',
      show.kind === 'story' ? `${show.title}, part ${index + 1} of ${show.steps.length}` : show.title,
    )
    if (clip) setCommandAudio(say.id, clip)
    show.waiting = say.id
    show.at = index + 1
    show.touched = Date.now()
    show.clips.delete(index)
    // The one after is made ready while this one is being said.
    if (show.steps[index + 1]) void voice(show, index + 1)
  } finally {
    show.busy = false
  }
}

/** Every check-in of a robot: hands over the next step when the robot is ready for it. */
export async function showOnHeartbeat(robotId: string, mode: string | null | undefined): Promise<void> {
  await banterOnHeartbeat(robotId, mode)
  const show = current(robotId)
  if (!show) return
  if (show.waiting === 'reply') {
    // Still thinking or speaking: the reply it follows is not over.
    if (mode !== 'idle' && mode !== 'clock') return
    show.waiting = null
  }
  if (show.waiting !== null || Date.now() < show.readyAt) return
  // A check-in waits only a moment for a voice to be made: a long step on a small server can take
  // longer than the robot waits for its answer, and the robot would take the server for gone (and
  // the step would be handed to a connection nobody is reading any more). It checks in again in a
  // moment, and gets the step then.
  if (show.steps[show.at] && !show.voiced.has(show.at)) {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([voice(show, show.at), new Promise((resolve) => { timer = setTimeout(resolve, VOICE_WAIT_MS) })])
    clearTimeout(timer)
    if (shows.get(robotId) !== show || !show.voiced.has(show.at)) return
  }
  await next(show)
}

/** A command came back from the robot: the step is over (next one, please), or it was cut short. */
export function showOnDone(robotId: string, commandId: number, ok: boolean): void {
  banterOnDone(robotId, commandId, ok)
  const show = shows.get(robotId)
  if (!show || show.waiting !== commandId) return
  if (!ok) {
    stopShow(robotId)
    return
  }
  show.touched = Date.now()
  show.waiting = null
  show.readyAt = Date.now() + (show.steps[show.at - 1]?.holdMs ?? 0)
}
