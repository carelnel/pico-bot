// The Mic & speaker page: a robot sends what its microphone hears for a few seconds, the page shows
// the level while it arrives, and afterwards says how good it was. The recording stays in memory,
// one for each robot, and is thrown away after ten minutes. Nobody works out what was said.
import { judgeMic, levelled, MIC_FRAME, MIC_SHIFT_USUAL, micFrame } from '../../shared/miclevel'
import type { MicFrame, MicReport } from '../../shared/miclevel'
import { useDb } from './db'
import { pcmToWav } from './speech'

const KEEP_MS = 10 * 60_000
/** The longest a robot is asked to listen, and a little more. */
const MOST_BYTES = 31 * 32_000

interface Check {
  id: number
  commandId: number
  seconds: number
  askedAt: number
  state: 'waiting' | 'listening' | 'done' | 'failed'
  shift: number
  frames: MicFrame[]
  pcm: Buffer
  report: MicReport | null
  problem: string | null
  timer: ReturnType<typeof setTimeout>
}
const checks = new Map<string, Check>()
let count = 0

/** Before the robot is asked: what it sends next is this check's. */
export function expectMic(robotId: string, commandId: number, seconds: number): void {
  clearTimeout(checks.get(robotId)?.timer)
  const timer = setTimeout(() => checks.delete(robotId), KEEP_MS)
  timer.unref?.()
  checks.set(robotId, { id: ++count, commandId, seconds, askedAt: Date.now(), state: 'waiting', shift: MIC_SHIFT_USUAL, frames: [], pcm: Buffer.alloc(0), report: null, problem: null, timer })
}

/** The robot's recording, while it arrives. */
export async function hearMic(robotId: string, body: AsyncIterable<Buffer>, shift: number): Promise<void> {
  const check = checks.get(robotId)
  if (!check || check.state !== 'waiting') throw createError({ statusCode: 409, statusMessage: 'Nobody asked for this.' })
  check.state = 'listening'
  if (Number.isInteger(shift) && shift >= 0 && shift <= 24) check.shift = shift
  const chunks: Buffer[] = []
  let bytes = 0
  let rest = Buffer.alloc(0)
  try {
    for await (const chunk of body) {
      bytes += chunk.length
      if (bytes > MOST_BYTES) throw createError({ statusCode: 413, statusMessage: 'That is longer than was asked for.' })
      chunks.push(chunk)
      rest = Buffer.concat([rest, chunk])
      while (rest.length >= MIC_FRAME * 2) {
        check.frames.push(micFrame(samples(rest.subarray(0, MIC_FRAME * 2))))
        rest = rest.subarray(MIC_FRAME * 2)
      }
    }
    check.pcm = Buffer.concat(chunks)
    // The first moment of a microphone is a pop.
    check.report = judgeMic(check.frames.slice(2), check.shift)
    check.state = 'done'
  } catch (error) {
    check.state = 'failed'
    check.problem = 'The recording stopped halfway. Is the Wi-Fi weak where the robot stands?'
    throw error
  }
}

const samples = (b: Buffer) => Int16Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2))

export interface MicStatus { id: number; commandId: number; state: Check['state']; seconds: number; askedAt: number; shift: number; levels: MicFrame[]; report: MicReport | null; clip: boolean; /** Why it didn't work. */ problem: string | null }
export function micStatus(robotId: string): MicStatus | null {
  const c = checks.get(robotId)
  if (c?.state === 'waiting') {
    // It said it can't, or it never came to fetch the question.
    const command = useDb().prepare('SELECT status, error FROM commands WHERE id = ?').get(c.commandId) as { status: string; error: string | null } | undefined
    if (command?.status === 'failed') c.problem = command.error === 'busy' ? 'The robot is busy talking or listening. Try again in a moment.' : `The robot could not do it: ${command.error ?? 'it gave no reason'}.`
    else if (Date.now() - c.askedAt > 25_000) c.problem = 'The robot did not answer. Is it still switched on?'
    if (c.problem) c.state = 'failed'
  }
  return c ? { id: c.id, commandId: c.commandId, state: c.state, seconds: c.seconds, askedAt: c.askedAt, shift: c.shift, levels: c.frames.map((f) => ({ peak: f.peak, rms: Math.round(f.rms) })), report: c.report, clip: c.pcm.length > 0, problem: c.problem } : null
}

/** The recording as it came in, for the browser. */
export function micWav(robotId: string): Buffer | null {
  const c = checks.get(robotId)
  return c?.pcm.length ? Buffer.from(pcmToWav(c.pcm, 16000)) : null
}

/** The recording for the robot's own speaker: as loud as its voice is, so that it says something about the speaker. */
export function micForSpeaker(robotId: string): Buffer | null {
  const c = checks.get(robotId)
  if (!c?.pcm.length) return null
  const loud = levelled(samples(c.pcm.subarray(4096)))
  return Buffer.from(loud.buffer, loud.byteOffset, loud.byteLength)
}
