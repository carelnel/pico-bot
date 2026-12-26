// Rain, the sea, a fan and white noise, made here a slice at a time: nothing to download, no ffmpeg,
// and it never loops. Plain 16-bit sound at 16 kHz, which is what the robot plays.
import { Readable } from 'node:stream'
import type { NoiseKey } from '../../shared/sounds'

export const RATE = 16000
/** How far ahead of the ear it works: enough to ride out bad Wi-Fi, short enough to stop on time. */
const AHEAD_SECONDS = 2
const SLICE_SECONDS = 0.25

/** One of the sounds as a function that gives the next sample, between -1 and 1. */
export function noiseMaker(kind: NoiseKey, random: () => number = Math.random): () => number {
  const white = () => random() * 2 - 1
  // Pink noise (as much in every octave), the way Paul Kellet's filter makes it.
  const p = [0, 0, 0, 0, 0, 0, 0]
  const pink = () => {
    const w = white()
    p[0] = 0.99886 * p[0]! + w * 0.0555179
    p[1] = 0.99332 * p[1]! + w * 0.0750759
    p[2] = 0.969 * p[2]! + w * 0.153852
    p[3] = 0.8665 * p[3]! + w * 0.3104856
    p[4] = 0.55 * p[4]! + w * 0.5329522
    p[5] = -0.7616 * p[5]! - w * 0.016898
    const out = p[0] + p[1] + p[2] + p[3] + p[4] + p[5] + p[6]! + w * 0.5362
    p[6] = w * 0.115926
    return out * 0.11
  }
  // Below about 150 Hz the little speaker only rattles.
  let hpIn = 0
  let hpOut = 0
  const high = (x: number, keep: number) => {
    hpOut = keep * (hpOut + x - hpIn)
    hpIn = x
    return hpOut
  }
  let lp = 0
  let lp2 = 0
  const low = (x: number, a: number) => {
    lp += a * (x - lp)
    lp2 += a * (lp - lp2)
    return lp2
  }
  let t = 0
  const step = 1 / RATE

  if (kind === 'rain') {
    // A steady hiss that drifts a little, with single drops: short bits of ringing at their own pitch.
    const drops: { left: number; f: number; phase: number; gain: number; fade: number }[] = []
    return () => {
      t += step
      if (drops.length < 12 && random() < 38 * step) {
        const f = 900 + random() * 2600
        drops.push({ left: 1, f, phase: 0, gain: 0.05 + random() ** 3 * 0.3, fade: Math.exp(-step / (0.004 + random() * 0.012)) })
      }
      let d = 0
      for (let i = drops.length - 1; i >= 0; i--) {
        const x = drops[i]!
        x.phase += x.f * step * Math.PI * 2
        d += Math.sin(x.phase) * x.left * x.gain
        x.left *= x.fade
        if (x.left < 0.01) drops.splice(i, 1)
      }
      const drift = 1 + 0.12 * Math.sin(t * 0.31) + 0.08 * Math.sin(t * 0.083 + 1)
      return low(high(white(), 0.86), 0.55) * 0.42 * drift + d
    }
  }
  if (kind === 'sea') {
    // Two rows of waves that don't keep step: each swells up, breaks (brighter) and draws back slowly.
    const waves = [{ at: 0.05, long: 11 }, { at: 0.55, long: 14.5 }]
    const swell = (x: number) => (x < 0.35 ? (1 - Math.cos((x / 0.35) * Math.PI)) / 2 : ((1 + Math.cos(((x - 0.35) / 0.65) * Math.PI)) / 2) ** 1.4)
    return () => {
      let up = 0
      for (const w of waves) {
        w.at += step / w.long
        if (w.at >= 1) {
          w.at -= 1
          w.long = 9 + random() * 7
        }
        up = Math.max(up, swell(w.at))
      }
      return low(high(pink(), 0.95), 0.12 + 0.45 * up) * (0.35 + 1.5 * up)
    }
  }
  if (kind === 'fan') {
    // Moving air, and the blades going round in it.
    return () => {
      t += step
      const blades = 1 + 0.14 * Math.sin(t * 2 * Math.PI * 23) + 0.05 * Math.sin(t * 2 * Math.PI * 0.4)
      return low(high(pink(), 0.95), 0.3) * 2.1 * blades + 0.018 * Math.sin(t * 2 * Math.PI * 233)
    }
  }
  return () => low(high(white(), 0.93), 0.75) * 0.33
}

/** The next `samples` of it as bytes. `gain` runs from its first to its last value over the slice. */
export function slice(next: () => number, samples: number, from = 1, to = from): Buffer {
  const out = Buffer.allocUnsafe(samples * 2)
  for (let i = 0; i < samples; i++) {
    const v = next() * (from + ((to - from) * i) / samples)
    out.writeInt16LE(Math.round(Math.max(-0.95, Math.min(0.95, v)) * 32767), i * 2)
  }
  return out
}

/**
 * The sound as a stream that keeps the pace of the clock. `left` says how many seconds it may still
 * play (null: for ever); over the last `fade` of them it gets softer, and then it ends.
 */
export function noiseStream(kind: NoiseKey, left: () => number | null, fade: number): Readable {
  const next = noiseMaker(kind)
  const began = Date.now()
  let made = 0
  let loud = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const stream = new Readable({
    highWaterMark: RATE,
    read() {
      const ahead = made - (Date.now() - began) / 1000
      const wait = Math.max(0, (ahead - AHEAD_SECONDS) * 1000)
      clearTimeout(timer)
      timer = setTimeout(() => {
        const rest = left()
        if (rest !== null && rest <= 0) return void stream.push(null)
        // Two seconds to come in, and what is left of the timer to go out (heard a moment after it is made).
        const target = Math.min(1, (made + SLICE_SECONDS) / 2, rest === null ? 1 : Math.max(0, rest - ahead) / fade)
        const bytes = slice(next, RATE * SLICE_SECONDS, loud, target)
        loud = target
        made += SLICE_SECONDS
        stream.push(bytes)
      }, wait)
    },
    destroy(error, done) {
      clearTimeout(timer)
      done(error)
    },
  })
  return stream
}
