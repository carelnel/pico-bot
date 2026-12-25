// What the two arms do for each gesture. One list feeds the robot (the firmware gets it in
// moves_data.py and motion.py plays it on the servos) and the portal's picture of the robot, so the
// arms in the browser move as the real ones do.
//
// A step is [left arm, right arm, milliseconds]: where each arm is once that long has passed, as a
// percentage of the way from "at rest" (0) to "up" (100), the two angles set under Movement. Over 100
// reaches higher, below 0 hangs lower; null leaves that arm where it is.
import type { GestureKey } from './face'

export type ArmStep = [number | null, number | null, number]

export const armMoves: Record<Exclude<GestureKey, 'none'>, ArmStep[]> = {
  center: [[0, 0, 500]],
  flap: [[63, 63, 160], [0, 0, 160], [63, 63, 160], [0, 0, 160], [63, 63, 160], [0, 0, 160]],
  wave: [[null, 133, 300], [null, 89, 180], [null, 133, 180], [null, 89, 180], [null, 133, 180], [null, 89, 180], [null, 133, 180], [null, 0, 400]],
  dance: [[100, 0, 250], [0, 100, 250], [100, 0, 250], [0, 100, 250], [100, 0, 250], [0, 100, 250], [0, 0, 500]],
  cheer: [[144, 144, 250], [111, 111, 150], [144, 144, 150], [111, 111, 150], [144, 144, 150], [111, 111, 150], [144, 144, 150], [0, 0, 500]],
  // It stays drooped until something else moves it.
  droop: [[-22, -22, 900]],
  shrug: [[48, 48, 220], [48, 48, 450], [0, 0, 380]],
  startle: [[72, 72, 110], [72, 72, 320], [0, 0, 650]],
  stretch: [[125, 125, 900], [140, 140, 350], [125, 125, 350], [0, 0, 900]],
  giggle: [[28, 28, 110], [6, 6, 110], [28, 28, 110], [6, 6, 110], [28, 28, 110], [0, 0, 220]],
}

/**
 * While it talks: a small lift of one arm or both on a word it leans on, the way people talk with
 * their hands. Small and slow on purpose: the speaker is working at the same moment, and big quick
 * moves are what dips the power supply.
 */
export const talkBeats: ArmStep[][] = [
  [[20, null, 240], [20, null, 260], [3, null, 420]],
  [[null, 20, 240], [null, 20, 260], [null, 3, 420]],
  [[14, 14, 260], [14, 14, 220], [2, 2, 420]],
]
/** At least this long between two of them, and how loud (0..255) a word must be to earn one. */
export const TALK_BEAT_GAP_MS = 1400
export const TALK_BEAT_LEVEL = 150

/** Where the arms are `ms` into a list of steps, starting from `from`: [left, right], or null once it is over. */
export function armsAt(steps: ArmStep[], ms: number, from: [number, number]): [number, number] | null {
  let l = from[0]
  let r = from[1]
  let t = ms
  for (const [sl, sr, dur] of steps) {
    const tl = sl ?? l
    const tr = sr ?? r
    if (t < dur) {
      // Ease in and out, in 256ths, as the firmware does.
      const x = Math.floor((t * 256) / dur)
      const s = (x * x * (768 - 2 * x)) >> 16
      return [l + (((tl - l) * s) >> 8), r + (((tr - r) * s) >> 8)]
    }
    t -= dur
    l = tl
    r = tr
  }
  return null
}

/** Where a list of steps leaves the arms. */
export function armsAfter(steps: ArmStep[], from: [number, number]): [number, number] {
  let [l, r] = from
  for (const [sl, sr] of steps) {
    l = sl ?? l
    r = sr ?? r
  }
  return [l, r]
}

export const movesMs = (steps: ArmStep[]): number => steps.reduce((sum, s) => sum + s[2], 0)
