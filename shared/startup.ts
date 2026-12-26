// The little show a robot puts on when it gets power: a spark on the face, a ring of light filling up
// around the edge (the chest's LED ring fills along with it), the spark splitting into two eyes that
// open happily, and a short chime. About three seconds, and it needs nothing from the network, so it
// plays before the robot even looks for Wi-Fi.
//
// The portal's preview (StartupFace.vue, lib/chime.ts) and the firmware (startup.py, fed by the
// generated startup_data.py) both play from these numbers, so what you see and hear here is what the
// robot does.
import { faceGeometry } from './face'

/** Milliseconds from power-on. */
export const startupTimeline = {
  /** A dot of light grows in the middle of the screen. */
  sparkEnd: 450,
  /** Dots light up one by one around the edge, clockwise from the top. */
  ringEnd: 1450,
  /** The ring goes out and the spark splits into two dots that glide to where the eyes go. */
  splitEnd: 1800,
  /** The eyes open, happy. */
  hello: 1800,
  /** The usual face takes over. */
  end: 2900,
  /** When the chime starts: its top note lands as the eyes open. */
  chimeAt: 1590,
}

export const startupRing = {
  dots: 20,
  radius: 98,
  dotRadius: 5,
  sparkRadius: 12,
  /** The size each eye-dot grows to as it reaches its place. */
  eyeDotRadius: 17,
}

/** Where ring dot i sits: the same order as the chest's 20-LED ring, which starts just left of the top. */
export function ringDot(i: number): [number, number] {
  const a = ((-90 + (i - 1.5) * (360 / startupRing.dots)) * Math.PI) / 180
  return [Math.round(120 + Math.cos(a) * startupRing.radius), Math.round(120 + Math.sin(a) * startupRing.radius)]
}

/** How many ring dots are lit at time t. */
export function ringLit(t: number): number {
  const { sparkEnd, ringEnd } = startupTimeline
  if (t < sparkEnd) return 0
  if (t >= ringEnd) return startupRing.dots
  return Math.min(startupRing.dots, 1 + Math.floor(((t - sparkEnd) * startupRing.dots) / (ringEnd - sparkEnd)))
}

export function smooth(x: number): number {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}

/** The spark's radius while it grows (an overshooting pop, then settles). */
export function sparkRadius(t: number): number {
  const x = Math.max(0, Math.min(1, t / startupTimeline.sparkEnd))
  const pop = x < 0.7 ? smooth(x / 0.7) * 1.25 : 1.25 - 0.25 * smooth((x - 0.7) / 0.3)
  return Math.round(startupRing.sparkRadius * pop)
}

/** The two eye-dots while they glide apart: [dx from the middle, y, radius]. `spacing` is the face's own slider. */
export function splitDots(t: number, spacing = 0): [number, number, number] {
  const { ringEnd, splitEnd } = startupTimeline
  const k = smooth((t - ringEnd) / (splitEnd - ringEnd))
  return [
    Math.round((faceGeometry.eyeDX + spacing) * k),
    Math.round(120 + (faceGeometry.eyeY - 120) * k),
    Math.round(startupRing.sparkRadius + (startupRing.eyeDotRadius - startupRing.sparkRadius) * k),
  ]
}

// --- The chime ---------------------------------------------------------------------------------

export interface ChimeNote {
  /** Milliseconds from the start of the chime. */
  at: number
  /** Hz; with `to`, it glides there over the note. */
  freq: number
  to?: number
  ms: number
  /** 0..1, how loud next to the other notes. */
  gain: number
  /** Stays at full loudness for this long (ms) before it fades: a beep rather than a bell. */
  hold?: number
}

export interface Chime {
  key: string
  label: string
  blurb: string
  notes: ChimeNote[]
}

/**
 * Each note is a soft bell: a sine with a quieter one an octave up, a 5 ms fade-in, then a fade-out
 * that starts fast and tails off. The firmware synthesises exactly this (startup.py).
 */
export const chimes: Chime[] = [
  {
    key: 'twinkle',
    label: 'Twinkle',
    blurb: 'Four rising bell notes. The classic.',
    notes: [
      { at: 0, freq: 1047, ms: 420, gain: 0.7 },
      { at: 70, freq: 1319, ms: 420, gain: 0.7 },
      { at: 140, freq: 1568, ms: 450, gain: 0.75 },
      { at: 210, freq: 2093, ms: 700, gain: 0.9 },
    ],
  },
  {
    key: 'hello',
    label: 'Hel-lo',
    blurb: 'Two notes, like a doorbell saying hi.',
    notes: [
      { at: 0, freq: 1568, ms: 360, gain: 0.85 },
      { at: 210, freq: 2093, ms: 650, gain: 0.9 },
    ],
  },
  {
    key: 'bubble',
    label: 'Bubble',
    blurb: 'A playful bloop-bloop, up and up.',
    notes: [
      { at: 0, freq: 520, to: 1040, ms: 150, gain: 0.9 },
      { at: 170, freq: 780, to: 1560, ms: 170, gain: 0.9 },
      { at: 210, freq: 2093, ms: 480, gain: 0.55 },
    ],
  },
]
export const chimeKeys = ['twinkle', 'hello', 'bubble', 'off'] as const
export type ChimeKey = (typeof chimeKeys)[number]

export function chime(key: string | null | undefined): Chime | undefined {
  return chimes.find((c) => c.key === key)
}

/** The chime's length in milliseconds. */
export function chimeMs(c: Pick<Chime, 'notes'>): number {
  return Math.max(0, ...c.notes.map((n) => n.at + n.ms))
}

/** The fade-in, in milliseconds. */
export const CHIME_ATTACK_MS = 5
/** How loud the octave above each note is, next to the note itself (out of 4). */
export const CHIME_OCTAVE = 1

/** A note's loudness (0..1) at `i` samples of `n`: `attack` samples of fade-in, full until `hold`, then the fade-out. */
export function chimeEnvelope(i: number, n: number, attack: number, hold = attack): number {
  if (i < attack) return i / attack
  if (i < hold) return 1
  const r = (n - i) / (n - hold)
  return r * r
}

export const CHIME_RATE = 16000

/**
 * The chime as samples (-1..1) at 16 kHz: the same sum of bell notes the firmware renders, so the
 * portal can play exactly what the robot's speaker will. `volume` is the robot's volume, 0..100.
 */
export function renderChime(key: string, volume = 70): Float32Array | null {
  const c = chime(key)
  return c ? renderNotes(c.notes, volume) : null
}

/** Any notes as samples, the way the robot makes them (firmware/audio.py: render). */
export function renderNotes(notes: ChimeNote[], volume = 70): Float32Array | null {
  if (!notes.length || volume <= 0) return null
  const total = Math.floor((chimeMs({ notes }) * CHIME_RATE) / 1000)
  const out = new Float32Array(total)
  const attack = Math.floor((CHIME_ATTACK_MS * CHIME_RATE) / 1000)
  for (const n of notes) {
    const start = Math.floor((n.at * CHIME_RATE) / 1000)
    const len = Math.min(Math.floor((n.ms * CHIME_RATE) / 1000), total - start)
    const to = n.to ?? n.freq
    const amp = (14000 * n.gain * volume) / 100 / 32768
    const hold = Math.max(attack, Math.min(len - 1, Math.floor(((n.hold ?? 0) * CHIME_RATE) / 1000)))
    let phase = 0
    for (let i = 0; i < len; i++) {
      const f = n.freq + ((to - n.freq) * i) / len
      const s = Math.sin(2 * Math.PI * phase)
      const h = Math.sin(4 * Math.PI * phase)
      const v = ((s * (4 - CHIME_OCTAVE) + h * CHIME_OCTAVE) / 4) * chimeEnvelope(i, len, attack, hold) * amp
      out[start + i] = Math.max(-1, Math.min(1, out[start + i]! + v))
      phase += f / CHIME_RATE
    }
  }
  return out
}
