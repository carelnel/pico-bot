// The little sounds around listening, like on a two-way radio: "go ahead" when it starts to listen,
// "got it" when it has heard you, and "never mind" when nobody said anything and it stops.
//
// The robot gets the notes of the chosen set with its settings (server/utils/settings.ts) and works
// out the sound itself, so a new set here needs no new firmware. The portal and the virtual robot
// play the same notes (app/lib/chime.ts).
import type { ChimeNote } from './startup'

/** The three moments: it listens, it heard you, it heard nothing. */
export const toneMoments = ['start', 'heard', 'nothing'] as const
export type ToneMoment = (typeof toneMoments)[number]

export interface ToneSet {
  key: string
  label: string
  blurb: string
  start: ChimeNote[]
  heard: ChimeNote[]
  nothing: ChimeNote[]
}

// In every set, up means "your turn", two the same mean "got it", and down means "I stopped".
// They are short: it doesn't listen until the first one is over.
export const toneSets: ToneSet[] = [
  {
    key: 'radio',
    label: 'Two-way radio',
    blurb: 'Crisp beeps, like a walkie-talkie or a space capsule.',
    start: [{ at: 0, freq: 1480, ms: 70, hold: 55, gain: 0.6 }, { at: 80, freq: 1976, ms: 90, hold: 70, gain: 0.6 }],
    heard: [{ at: 0, freq: 1760, ms: 50, hold: 38, gain: 0.5 }, { at: 85, freq: 1760, ms: 50, hold: 38, gain: 0.5 }],
    nothing: [{ at: 0, freq: 740, ms: 120, hold: 95, gain: 0.7 }, { at: 140, freq: 494, ms: 200, hold: 150, gain: 0.8 }],
  },
  {
    key: 'bells',
    label: 'Soft bells',
    blurb: 'Gentle, and it goes with the power-on chimes.',
    start: [{ at: 0, freq: 1047, ms: 170, gain: 0.8 }, { at: 80, freq: 1568, ms: 180, gain: 0.9 }],
    heard: [{ at: 0, freq: 1568, ms: 130, gain: 0.7 }, { at: 100, freq: 1568, ms: 160, gain: 0.8 }],
    nothing: [{ at: 0, freq: 784, ms: 240, gain: 0.9 }, { at: 150, freq: 523, ms: 300, gain: 1 }],
  },
  {
    key: 'bubble',
    label: 'Bubble',
    blurb: 'A playful bloop up, a blip-blip, and a bloop down.',
    start: [{ at: 0, freq: 480, to: 1250, ms: 170, hold: 70, gain: 0.8 }],
    heard: [{ at: 0, freq: 900, to: 1300, ms: 70, hold: 30, gain: 0.7 }, { at: 90, freq: 900, to: 1300, ms: 80, hold: 30, gain: 0.7 }],
    nothing: [{ at: 0, freq: 900, to: 330, ms: 280, hold: 130, gain: 0.9 }],
  },
  {
    key: 'wood',
    label: 'Wooden taps',
    blurb: 'Low and dry, the least like a machine.',
    start: [{ at: 0, freq: 587, ms: 90, gain: 1 }, { at: 80, freq: 880, ms: 120, gain: 1 }],
    heard: [{ at: 0, freq: 880, ms: 70, gain: 0.9 }, { at: 90, freq: 880, ms: 90, gain: 0.9 }],
    nothing: [{ at: 0, freq: 587, ms: 130, gain: 1 }, { at: 130, freq: 392, ms: 200, gain: 1 }],
  },
  {
    key: 'tick',
    label: 'Barely there',
    blurb: 'One tiny tick for each. For a quiet office.',
    start: [{ at: 0, freq: 1760, ms: 60, gain: 0.5 }],
    heard: [{ at: 0, freq: 2349, ms: 40, gain: 0.4 }],
    nothing: [{ at: 0, freq: 587, ms: 130, gain: 0.6 }],
  },
]
export const toneSetKeys = ['radio', 'bells', 'bubble', 'wood', 'tick'] as const

export interface ToneSettings {
  set: (typeof toneSetKeys)[number]
  start: boolean
  heard: boolean
  nothing: boolean
  /** How loud, next to its voice (percent). */
  volume: number
}

export const defaultTones: ToneSettings = { set: 'radio', start: true, heard: true, nothing: true, volume: 60 }

/** The notes for one moment, as loud as they are set. */
export function toneNotes(tones: Pick<ToneSettings, 'set' | 'volume'>, moment: ToneMoment): ChimeNote[] {
  const set = toneSets.find((s) => s.key === tones.set) ?? toneSets[0]!
  return set[moment].map((n) => ({ ...n, gain: (n.gain * tones.volume) / 100 }))
}

/** One note as the robot takes it: start (ms), Hz, glide to Hz, length (ms), loudness, held at full for (ms). */
export type WireNote = [at: number, freq: number, to: number, ms: number, gain: number, hold: number]
export type RobotTones = Record<ToneMoment, WireNote[]>

/** What travels to the robot. A moment that is switched off (or all of them, while it is to be quiet) has no notes. */
export function robotTones(tones: ToneSettings, quiet = false): RobotTones {
  const wire = (moment: ToneMoment): WireNote[] =>
    quiet || !tones[moment] ? [] : toneNotes(tones, moment).map((n) => [n.at, n.freq, n.to ?? n.freq, n.ms, Math.round(n.gain * 1000) / 1000, n.hold ?? 0])
  return { start: wire('start'), heard: wire('heard'), nothing: wire('nothing') }
}

/** Notes from the robot's settings, for playing them in the browser. */
export const fromWire = (notes: WireNote[]): ChimeNote[] => notes.map(([at, freq, to, ms, gain, hold]) => ({ at, freq, to, ms, gain, hold }))
