// Talking to a robot through a phone: the Remote page records with the phone's microphone, and the
// robot answers as if it had heard it itself, with its own voice, face and arms. The phone stays silent.
//
// The recording arrives a piece at a time (/api/robots/:id/listen), and each answer says whether the
// speaker has been heard to stop. Then the page asks for the answer (/api/robots/:id/heard).
import type { H3Event } from 'h3'
import type { RobotSummary } from '../../shared/protocol'
import { asGuest, guestOf } from './guests'
import { feedHearing, hearingsNow, heardFed } from './hearing'
import { warmLocal } from './localAi'
import type { Hearing } from './respond'
import { listenAgain, tellRobot } from './respond'
import { markActive, queueCommand } from './robots'
import { settingsFor } from './settings'
import { speechStatus } from './speech'

/** Phones that may be talking to one robot at the same moment. */
const MOST_PHONES = 4
/** The name a page gives to one recording, so two phones don't end up in the same sentence. */
export const talkName = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[a-z0-9]{8,40}$/i.test(value)) throw createError({ statusCode: 400, statusMessage: 'Which recording is this?' })
  return value
}
const micOf = (robotId: string, talk: string) => `phone:${robotId}:${talk}`

/** The robot's face goes along with it, but only while it is there: nothing of this is worth catching up on later. */
function look(robot: RobotSummary, name: 'listening' | 'thinking' | 'neutral', seconds: number): void {
  if (robot.online) queueCommand(robot.id, { type: 'expression', name, seconds }, 'system')
}

export async function hearPhone(robot: RobotSummary, talk: string, piece: Buffer, first: boolean): Promise<{ end: boolean; spoke?: boolean }> {
  if (first) {
    if (hearingsNow(micOf(robot.id, '')) >= MOST_PHONES) throw createError({ statusCode: 429, statusMessage: 'Too many phones are talking to it at once. Try again in a moment.' })
    markActive(robot.id)
    warmLocal(robot.id)
    look(robot, 'listening', settingsFor(robot.id).voice.listenSeconds)
  }
  return feedHearing(robot.id, piece, first, undefined, micOf(robot.id, talk))
}

/** Says a sentence to the robot for whoever sent this request: a guest is answered the way a guest is. */
export async function tellFor(event: H3Event, robot: RobotSummary, text: string, hearing?: Hearing, started?: number) {
  const guest = guestOf(event)
  if (guest) {
    const { say, expression, chest, gesture, ms, silent } = await asGuest(guest, () => tellRobot(robot.id, text, hearing, started))
    return { say, expression, chest, gesture, ms, silent }
  }
  const reply = await tellRobot(robot.id, text, hearing, started)
  // "Let's talk", from the portal: from here on it is spoken to the robot itself.
  if (reply.command === 'talk_start' && robot.capabilities.audio) listenAgain(robot.id, reply, text)
  return reply
}

/** The recording is over: what was said, and the robot's answer to it. `heard` is empty when there were no words in it. */
export async function answerPhone(event: H3Event, robot: RobotSummary, talk: string, cancel: boolean) {
  const started = Date.now()
  const fed = heardFed(micOf(robot.id, talk))
  if (!fed) throw createError({ statusCode: 410, statusMessage: 'That recording is gone. Please say it again.' })
  if (cancel) {
    look(robot, 'neutral', 1)
    return { heard: '', say: '' }
  }
  const heard = (await fed.text).trim().slice(0, 500)
  if (!heard) {
    look(robot, 'neutral', 1)
    // No words can also mean that nobody was there to listen.
    if (fed.spoke() === undefined && !(await speechStatus()).ok) throw createError({ statusCode: 503, statusMessage: 'The speech service isn\'t running, so it can\'t hear you. System, Check-up says more.' })
    return { heard: '', say: '' }
  }
  look(robot, 'thinking', 20)
  const { sttModel } = settingsFor(robot.id).voice
  return { heard, ...(await tellFor(event, robot, heard, { how: 'phone', whisper: sttModel, hearMs: Date.now() - started }, started)) }
}
