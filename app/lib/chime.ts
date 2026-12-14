// Plays a startup chime in the browser: the same samples the robot's speaker plays (shared/startup.ts).
import { CHIME_RATE, renderChime } from '~~/shared/startup'

let ctx: AudioContext | null = null

/** Plays the chime `delayMs` from now. Returns a function that stops it. */
export function playChime(key: string, volume = 70, delayMs = 0): () => void {
  const samples = renderChime(key, volume)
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
