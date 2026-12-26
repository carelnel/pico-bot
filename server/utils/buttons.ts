// The touch buttons on the robot's base. The robot tells the presses apart and does a handful of
// things itself (talk, stop, mute, louder, quieter, sleep: firmware/picobot.py); for the rest it
// says which button was pressed how, and what that means is looked up here. An action is carried
// out as if its sentence had been spoken, so it gives the same answer, in the same voice, with the
// same privacy in a demo.
import { buttonAction, buttonKeys, pressKeys, slotUsed } from '../../shared/buttons'
import type { ButtonKey, ButtonSlot, PressKey } from '../../shared/buttons'
import type { RobotSummary } from '../../shared/protocol'
import { guarding } from './care'
import { focusFor } from './day'
import { kvGet } from './db'
import { canShow, stopDemoShow } from './demo'
import { endGame } from './games'
import { fireHook } from './hooks'
import { nowPlaying, stopMusic } from './music'
import { acknowledge, soundNow } from './notify'
import { interruptRobot, listenAgain, tellRobot } from './respond'
import { stopwatchKey } from './ticker'
import { getRobot, queueCommand } from './robots'
import { getSettings, updateSection, settingsFor } from './settings'

/** What each robot was asked with a button and is still working on, in order. */
const running = new Map<string, { asked: string[]; last: Promise<unknown> }>()
/** An answer is in the making: the robot checks in more often until it is there. */
export const buttonPending = (robotId: string): boolean => running.has(robotId)

/** Whether the thing an on/off action switches is on for this robot right now. */
function isOn(key: string, robotId: string): boolean {
  switch (key) {
    case 'stopwatch': return kvGet<number | null>(stopwatchKey(robotId), null) !== null
    case 'focus': return focusFor(robotId) !== null
    case 'dnd': return soundNow(settingsFor(robotId)).mode === 'dnd'
    case 'lamp': return kvGet<number | null>(`lamp:${robotId}`, null) !== null
    case 'music': return nowPlaying(robotId) !== null
    case 'guard': return guarding(robotId) !== null
    default: return false
  }
}

/** The sentence a press stands for, or null when the server has nothing to say to it. */
export function phraseFor(slot: ButtonSlot, robotId: string): string | null {
  if (!slotUsed(slot)) return null
  if (slot.do === 'say') return slot.text
  if (slot.do.startsWith('own:')) return getSettings().own.commands.find((c) => `own:${c.id}` === slot.do)?.phrases[0] ?? null
  const a = buttonAction(slot.do)
  return (a?.off && isOn(a.key, robotId) ? a.off : a?.phrase) ?? null
}

async function carryOut(robotId: string, slot: ButtonSlot): Promise<void> {
  const phrase = phraseFor(slot, robotId)
  if (!phrase) {
    // Its own command was removed from Things to say: a puzzled look beats a robot that ignores you.
    if (slotUsed(slot)) queueCommand(robotId, { type: 'expression', name: 'confused', seconds: 3 }, 'system')
    return
  }
  // In the middle of a game a sentence is taken as an answer. A button is not one: it ends the game.
  if (slot.do !== 'repeat') endGame(robotId)
  const reply = await tellRobot(robotId, phrase)
  // It asked something back (a riddle, a quiz): the microphone opens for the answer.
  if (getRobot(robotId).capabilities.audio) listenAgain(robotId, reply, phrase)
}

/** One thing after the other; the same thing again while it is still being worked on is an impatient finger. */
function ask(robotId: string, slot: ButtonSlot): Promise<unknown> {
  const what = `${slot.do} ${slot.text}`
  const now = running.get(robotId) ?? { asked: [], last: Promise.resolve() }
  if (now.asked.includes(what) || now.asked.length >= 3) return now.last
  now.asked.push(what)
  running.set(robotId, now)
  now.last = now.last
    .then(() => carryOut(robotId, slot))
    .catch((error) => console.error('[button]', error))
    .finally(() => {
      now.asked.splice(now.asked.indexOf(what), 1)
      if (!now.asked.length) running.delete(robotId)
    })
  return now.last
}

/** "Stop everything": what the robot can't end by itself. */
async function stopAll(robotId: string): Promise<void> {
  interruptRobot(robotId)
  endGame(robotId)
  if (nowPlaying(robotId)) await stopMusic(robotId)
}

/**
 * A button was pressed. `detail` is "right,double,ask": which button, how, and what the robot made
 * of it ('ask', something it did itself, or 'show': the press ended its show).
 */
export async function onButton(robot: RobotSummary, detail: string): Promise<void> {
  const [button, press, did] = detail.split(',') as [ButtonKey, PressKey, string | undefined]
  if (!buttonKeys.includes(button) || !pressKeys.includes(press)) return
  // Something is ringing: any button is "yes, I heard you", and nothing else.
  const rang = acknowledge(robot.id)
  const slot = settingsFor(robot.id).buttons[button][press]
  void fireHook('touch', robot, { how: 'button', button, press, action: rang ? 'silence' : did === 'ask' ? slot.do : did ?? 'none' })
  if (rang) return
  if (did === 'stop') return stopAll(robot.id)
  // Going by the settings of this moment, not by what the robot remembers. When the slot has just
  // been given to something the robot does itself, the press does nothing this once.
  if (did === 'ask' && slotUsed(slot) && !buttonAction(slot.do)?.robot) await ask(robot.id, slot)
}

/** The portal's "Try it": the same as pressing the button, on a robot that may not have any. */
export async function tryButton(robot: RobotSummary, slot: ButtonSlot): Promise<void> {
  const settings = settingsFor(robot.id)
  switch (slot.do) {
    case 'talk': return void queueCommand(robot.id, { type: 'listen' }, 'portal')
    case 'converse': return void queueCommand(robot.id, { type: 'listen', talk: true }, 'portal')
    case 'sleep': return void queueCommand(robot.id, robot.state.mode === 'sleeping' ? { type: 'expression', name: 'happy', seconds: 2 } : { type: 'sleep' }, 'portal')
    case 'mute': return void updateSection('sound', { muted: !settings.sound.muted }, robot.id)
    case 'louder':
    case 'quieter':
      return void updateSection('voice', { volume: Math.max(0, Math.min(100, settings.voice.volume + (slot.do === 'louder' ? 10 : -10))) }, robot.id)
    case 'stop':
      acknowledge(robot.id)
      if (canShow(robot) && robot.state.mode === 'show') stopDemoShow(robot.id)
      return stopAll(robot.id)
    default: await ask(robot.id, slot)
  }
}
