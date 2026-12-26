// The list of times the wake word fired, and what the ones marked "that wasn't me" say about the
// sensitivity.

export interface WakeEntry {
  id: number
  robotId: string
  at: string
  engine: 'openwakeword' | 'whisper'
  /** The word it was listening for: a model's key, or the typed phrase. */
  word: string
  /** How sure it was, 0 to 1. Null from a speech service that doesn't say. */
  score: number | null
  /** What Whisper made of it (typed phrases only). */
  heardWord: string | null
  /** What was said after it. Null while it is still listening, empty when nobody spoke. */
  heard: string | null
  /** What you said about it. */
  mark: 'false' | 'real' | null
}

/** How sure it has to be to wake at a sensitivity. The same sums as in speech/wake.py. */
export const neededScore = (engine: WakeEntry['engine'], sensitivity: number): number => (engine === 'openwakeword' ? 1 - sensitivity : 0.78 + 0.2 * (1 - sensitivity))

/** Called for real: you said so, or something was said after it and you didn't say otherwise. */
export const isReal = (w: WakeEntry): boolean => w.mark === 'real' || (w.mark === null && Boolean(w.heard))

export type WakeAdvice =
  /** Turn it down: this many false ones would not have woken it, and this many real ones still would. */
  | { kind: 'lower'; sensitivity: number; stops: number; falses: number; keeps: number; reals: number }
  /** The false ones sound as much like the word as the real ones: another word helps, a slider doesn't. */
  | { kind: 'word'; falses: number; reals: number }
  /** Too few to say anything about. */
  | { kind: 'more'; falses: number; reals: number }
  | { kind: 'none' }

/** What to do about the false wake-ups, judged by the ones for the word it listens to now. */
export function wakeAdvice(entries: WakeEntry[], now: { engine: WakeEntry['engine']; word: string; sensitivity: number }): WakeAdvice {
  const need = neededScore(now.engine, now.sensitivity)
  // Only those that would still wake it as it is set now: what an earlier change solved is solved.
  const mine = entries.filter((e) => e.engine === now.engine && e.word === now.word && e.score !== null && e.score >= need - 1e-9)
  const falses = mine.filter((e) => e.mark === 'false').map((e) => e.score!)
  const reals = mine.filter(isReal).map((e) => e.score!)
  if (!falses.length) return { kind: 'none' }
  if (falses.length < 2 || reals.length < 3) return { kind: 'more', falses: falses.length, reals: reals.length }
  let best: Extract<WakeAdvice, { kind: 'lower' }> | null = null
  // From where it is now downwards, a notch of the slider at a time.
  for (let s = Math.round((now.sensitivity - 0.05) * 20) / 20; s >= 0.1 - 1e-9; s = Math.round((s - 0.05) * 20) / 20) {
    const bar = neededScore(now.engine, s)
    const stops = falses.filter((x) => x < bar - 1e-9).length
    const keeps = reals.filter((x) => x >= bar - 1e-9).length
    // Being ignored is worse than an odd false alarm: at most one real call in ten may be lost.
    if (keeps < reals.length * 0.9) break
    if (stops > (best?.stops ?? 0)) best = { kind: 'lower', sensitivity: s, stops, falses: falses.length, keeps, reals: reals.length }
  }
  return best ?? { kind: 'word', falses: falses.length, reals: reals.length }
}
