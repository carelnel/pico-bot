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
// piece at a time, and each answer says whether it has heard the end yet. A phone on the Remote page
// lends a real robot its microphone the same way (server/utils/phoneTalk.ts).
interface Hearing { into: PassThrough; text: Promise<string>; spoke: () => boolean | undefined; ended: boolean; timer: ReturnType<typeof setTimeout> }
/** Kept per microphone: a virtual robot's own (its id), or a phone's. */
const hearings = new Map<string, Hearing>()
export const hearingsNow = (prefix: string): number => [...hearings.keys()].filter((k) => k.startsWith(prefix)).length

function drop(key: string, hearing: Hearing): void {
  clearTimeout(hearing.timer)
  hearing.into.end()
  if (hearings.get(key) === hearing) hearings.delete(key)
}

/**
 * The next piece of a recording for this robot, from the microphone `key` (`first` begins a new one). `end` once the speaker
 * has stopped; `spoke` says whether there was a voice (undefined when nobody can say).
 */
export async function feedHearing(robotId: string, piece: Buffer, first: boolean, asked?: Asked, key = robotId): Promise<{ end: boolean; spoke?: boolean }> {
  let hearing = hearings.get(key)
  if (first || !hearing) {
    if (hearing) drop(key, hearing)
    const into = new PassThrough()
    const made: Hearing = { into, text: Promise.resolve(''), spoke: () => undefined, ended: false, timer: setTimeout(() => drop(key, made), 200_000) }
    made.timer.unref?.()
    hearings.set(key, made)
    const live = hearLive(into, { sampleRate: 16000, hotwords: await likelyWords(robotId), robotId, startWithin: waitFor(robotId, asked), onEnd: () => { made.ended = true } })
    made.text = live.text
    made.spoke = live.spoke
    hearing = made
  }
  if (piece.length && !hearing.ended) hearing.into.write(piece)
  return { end: hearing.ended, spoke: hearing.spoke() }
}

/** What was heard in the recording that was fed, which is over now. Null when none was. */
export function heardFed(key: string): { text: Promise<string>; spoke: () => boolean | undefined } | null {
  const hearing = hearings.get(key)
  if (!hearing) return null
  drop(key, hearing)
  return hearing
}
