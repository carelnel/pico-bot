// How loud a robot hears: what a short recording says about its microphone, and which setting would
// suit it better. The microphone (INMP441) gives far more detail than is sent on; `shift` says which
// part of it is taken. One lower is twice as loud. config.py on the robot starts it at 14.

export const MIC_SHIFT_MIN = 9
export const MIC_SHIFT_MAX = 18
export const MIC_SHIFT_USUAL = 14
/** For people: 1 (quietest) to 10 (loudest). */
export const micStep = (shift: number): number => MIC_SHIFT_MAX + 1 - shift
export const shiftOfStep = (step: number): number => MIC_SHIFT_MAX + 1 - step

/** Samples in one reading of the level: 64 ms at 16 kHz. */
export const MIC_FRAME = 1024
export interface MicFrame { peak: number; rms: number }

export function micFrame(pcm: Int16Array): MicFrame {
  let peak = 0
  let sum = 0
  let mean = 0
  for (const v of pcm) mean += v
  mean /= pcm.length || 1
  for (const v of pcm) {
    const a = Math.abs(v)
    if (a > peak) peak = a
    sum += (v - mean) ** 2
  }
  return { peak, rms: Math.sqrt(sum / (pcm.length || 1)) }
}

/** Loudness against the loudest there can be: 0 is the top, -60 is next to nothing. */
export const decibels = (level: number): number => 20 * Math.log10(Math.max(level, 1) / 32768)
/** The same as a share of a meter's length, from -60 dB to the top. */
export const meter = (level: number): number => Math.max(0, Math.min(1, 1 + decibels(level) / 60))

export type MicVerdict = 'dead' | 'loud' | 'quiet' | 'fine' | 'unheard' | 'noisy'
export interface MicReport {
  verdict: MicVerdict
  title: string
  advice: string
  /** The setting that would suit better; the same as it was recorded with when nothing needs changing. */
  shift: number
  /** How loud the voice was, and the room between the words, in decibels below the top. */
  voice: number
  room: number
}

const at = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0
/** Where the loud moments of a sentence should land: well up, with room for somebody who shouts. */
const AIM = -10

/** What a recording says about the microphone. `shift`: the setting it was made with. */
export function judgeMic(frames: MicFrame[], shift: number): MicReport {
  const levels = frames.map((f) => f.rms).sort((a, b) => a - b)
  const room = decibels(at(levels, 0.15))
  const voice = decibels(at(levels, 0.92))
  const report = (verdict: MicVerdict, title: string, advice: string, to = shift): MicReport => ({ verdict, title, advice, shift: Math.max(MIC_SHIFT_MIN, Math.min(MIC_SHIFT_MAX, to)), voice: Math.round(voice), room: Math.round(room) })
  const top = Math.max(0, ...frames.map((f) => f.peak))
  if (!frames.length || Math.max(0, ...levels) < 0.7) {
    return report('dead', 'The microphone sends nothing', 'It gives the same value all the time, so this is a wire and not a setting. Check that VDD is on 3V3, that GND and L/R are both on GND, and that SCK, WS and SD are on the pins of the wiring table. Board test 6 on the Help page finds swapped wires.')
  }
  const clipped = frames.filter((f) => f.peak >= 32_700).length / frames.length
  if (clipped > 0.02) {
    return report('loud', 'It hears you too loudly', 'The loud parts hit the top and get cut off, which makes words harder to understand.', shift + (clipped > 0.25 ? 2 : 1))
  }
  if (voice - room < 8) {
    if (room > -34) return report('noisy', 'It hears a steady noise all the time', 'Loud enough to drown you out. The usual causes: the speaker or a servo wire right beside the microphone, L/R not on GND, or a fan close by. Try again once the room is quiet.')
    return report('unheard', 'It heard only the room', 'Nothing stood out as a voice. Try again and speak while the bar is moving. If you did speak, move closer and check that nothing covers the small hole in the microphone.')
  }
  // The loud moments of the words, leaving out a single cough or a knock on the table.
  const words = frames.filter((f) => decibels(f.rms) > room + 8).map((f) => f.peak).sort((a, b) => a - b)
  const loud = decibels(at(words, 0.9))
  const steps = Math.round((AIM - loud) / 6.02)
  if (steps >= 2 && shift > MIC_SHIFT_MIN) {
    return report('quiet', 'It hears you, but faintly', 'It will understand you better, and from further away, a bit louder.', shift - steps)
  }
  if (steps >= 2) return report('quiet', 'It hears you, but faintly', 'It is already set as loud as it goes. Speak closer to it, and check that nothing covers the small hole in the microphone.')
  return report('fine', 'It hears you well', top > 29_000 ? 'Just about as loud as it should be: no need to change anything.' : 'No need to change anything.')
}

/** A copy made as loud as a normal voice, for playing on the robot's speaker. */
export function levelled(pcm: Int16Array): Int16Array {
  let peak = 1
  for (const v of pcm) if (Math.abs(v) > peak) peak = Math.abs(v)
  const by = Math.min(64, 24_000 / peak)
  return pcm.map((v) => Math.round(v * by))
}
