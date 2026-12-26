// Plays a startup chime in the browser: the same samples the robot's speaker plays (shared/startup.ts).
import type { ChimeNote } from '~~/shared/startup'
import { CHIME_RATE, chime, renderNotes } from '~~/shared/startup'

let ctx: AudioContext | null = null

/** Plays the chime `delayMs` from now. Returns a function that stops it. */
export function playChime(key: string, volume = 70, delayMs = 0): () => void {
  return playNotes(chime(key)?.notes ?? [], volume, delayMs)
}

/** The same for any notes, such as a listening tone (shared/tones.ts). */
export function playNotes(notes: ChimeNote[], volume = 70, delayMs = 0): () => void {
  const samples = renderNotes(notes, volume)
  if (!samples || typeof window === 'undefined') return () => {}
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  const buffer = ctx.createBuffer(1, samples.length, CHIME_RATE)
  buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.connect(ctx.destination)
  src.start(ctx.currentTime + delayMs / 1000)
  return () => {
    try {
      src.stop()
    } catch {
      // already finished
    }
  }
}
