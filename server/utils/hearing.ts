import { PassThrough } from 'node:stream'
import type { Asked } from './respond'
import { askedWays } from './respond'
import { hearLive } from './speech'
import { listPersonalities } from './personality'

/** The names a robot is likely to hear, and the words its owner has had to correct before. */
export async function likelyWords(robotId: string): Promise<string> {
  const { ai, chat } = settingsFor(robotId)
  const names = [ai.robotName, ai.ownerName, ...(await listPersonalities()).map((p) => p.name), ...chat.corrections.map((c) => c.meant)].filter(Boolean)
  return [...new Set(names)].join(' ')
}

/** How a robot says it came to be listening (the X-Asked header); undefined when it is too old to say. */
export const askedOf = (header: string | undefined): Asked | undefined => askedWays.find((a) => a === header)

/** How long nobody may say anything: a conversation's own setting, or the usual for a press of the button. */
export const waitFor = (robotId: string, asked: Asked | undefined): number | undefined => (asked && asked !== 'tap' ? settingsFor(robotId).chat.answerSeconds : undefined)

// A real robot sends its recording as one request that is listened to while it arrives, and is
// told on that same connection when the speaker has stopped. A web page can't send a request
// while it is still making it (not over plain http), so the virtual robot sends its recording a
// piece at a time, and each answer says whether it has heard the end yet.
interface Hearing { into: PassThrough; text: Promise<string>; ended: boolean; timer: ReturnType<typeof setTimeout> }
const hearings = new Map<string, Hearing>()

function drop(robotId: string, hearing: Hearing): void {
  clearTimeout(hearing.timer)
  hearing.into.end()
  if (hearings.get(robotId) === hearing) hearings.delete(robotId)
}

/** The next piece of a virtual robot's recording (`first` begins a new one). True once the speaker has stopped. */
export async function feedHearing(robotId: string, piece: Buffer, first: boolean, asked?: Asked): Promise<boolean> {
  let hearing = hearings.get(robotId)
  if (first || !hearing) {
    if (hearing) drop(robotId, hearing)
    const into = new PassThrough()
    const made: Hearing = { into, text: Promise.resolve(''), ended: false, timer: setTimeout(() => drop(robotId, made), 200_000) }
    made.timer.unref?.()
    hearings.set(robotId, made)
    made.text = hearLive(into, { sampleRate: 16000, hotwords: await likelyWords(robotId), robotId, startWithin: waitFor(robotId, asked), onEnd: () => { made.ended = true } }).text
    hearing = made
  }
  if (piece.length && !hearing.ended) hearing.into.write(piece)
  return hearing.ended
}

/** What was heard in the recording that was fed, which is over now. Null when none was. */
export function heardFed(robotId: string): Promise<string> | null {
  const hearing = hearings.get(robotId)
  if (!hearing) return null
  drop(robotId, hearing)
  return hearing.text
}
