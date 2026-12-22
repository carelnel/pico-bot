// Robot effects on top of a Piper voice. Piper's voices are people; these make one sound like a
// small machine: a higher pitch, a metallic ring, a wobble, little chirps before and after it talks.
// The speech service applies them (speech/effects.py); this file is the list of knobs and presets
// the portal shows.
import { z } from 'zod'

const amount = z.number().min(0).max(1)

export const effectsSchema = z.object({
  /** The preset these values started from ('custom' once a slider moved). */
  preset: z.string().max(24),
  /** Semitones up (smaller, cuter) or down (bigger). The speed stays the same. */
  pitch: z.number().min(-12).max(12),
  /** A slow wobble in the pitch, like a tape that isn't quite steady. */
  warble: amount,
  /** The classic robot: every syllable on one flat note. */
  robot: amount,
  /** The note the robot effect sings on, in Hz. */
  robotHz: z.number().min(60).max(400),
  /** Ring modulation: a metallic, bell-like buzz under the voice. */
  ring: amount,
  ringHz: z.number().min(20).max(600),
  /** A short swirling double of the voice: shimmer. */
  shimmer: amount,
  /** Fewer bits and a lower sample rate: an old games console. */
  crush: amount,
  echo: amount,
  /** A small room around the voice. */
  reverb: amount,
  /** A narrow band, like a tiny speaker or a radio. */
  tiny: amount,
  /** Beeps and chirps around what it says. */
  chirps: z.enum(['off', 'start', 'end', 'both']),
  chirpStyle: z.enum(['chirp', 'beep', 'droid']),
})
export type VoiceEffects = z.infer<typeof effectsSchema>

const none: VoiceEffects = { preset: 'natural', pitch: 0, warble: 0, robot: 0, robotHz: 140, ring: 0, ringHz: 60, shimmer: 0, crush: 0, echo: 0, reverb: 0, tiny: 0, chirps: 'off', chirpStyle: 'chirp' }
export const defaultEffects: VoiceEffects = none

export interface EffectPreset {
  key: string
  label: string
  emoji: string
  blurb: string
  effects: VoiceEffects
}

const preset = (key: string, label: string, emoji: string, blurb: string, e: Partial<VoiceEffects>): EffectPreset => ({ key, label, emoji, blurb, effects: { ...none, ...e, preset: key } })

export const effectPresets: EffectPreset[] = [
  preset('natural', 'Natural', '🙂', 'The voice as Piper made it.', {}),
  preset('cute', 'Cute bot', '🤖', 'Higher and a bit wobbly, with a happy chirp at the end.', { pitch: 4, warble: 0.2, shimmer: 0.2, robot: 0.12, robotHz: 220, chirps: 'end', chirpStyle: 'chirp' }),
  preset('droid', 'Little droid', '🛸', 'Small, curious and beepy. Chirps before and after it talks.', { pitch: 6, warble: 0.3, robot: 0.3, robotHz: 260, ring: 0.12, ringHz: 45, tiny: 0.3, chirps: 'both', chirpStyle: 'droid' }),
  preset('tincan', 'Tin can', '🥫', 'Metallic and hollow, like it is talking from inside a tin.', { pitch: 1, ring: 0.4, ringHz: 70, tiny: 0.7, crush: 0.12, reverb: 0.15 }),
  preset('retro', 'Retro computer', '🕹️', 'Crunchy and flat, straight from an old arcade machine.', { robot: 0.6, robotHz: 110, crush: 0.55, tiny: 0.4, chirps: 'start', chirpStyle: 'beep' }),
  preset('big', 'Big unit', '🦾', 'Deep and steady. A much larger robot than it really is.', { pitch: -5, robot: 0.25, robotHz: 85, reverb: 0.25, ring: 0.1, ringHz: 30 }),
  preset('helmet', 'Space helmet', '👩‍🚀', 'A radio voice from inside a helmet, with a little echo.', { tiny: 1, echo: 0.2, reverb: 0.2, crush: 0.1, chirps: 'end', chirpStyle: 'beep' }),
  preset('glitch', 'Glitchy', '⚡', 'Something came loose. Shimmery, warbly and a bit broken.', { pitch: 2, warble: 0.7, shimmer: 0.6, crush: 0.3, ring: 0.2, ringHz: 140, chirps: 'both', chirpStyle: 'droid' }),
]
export const effectPresetKeys = effectPresets.map((p) => p.key) as [string, ...string[]]

export function effectPreset(key: string | null | undefined): EffectPreset | undefined {
  return effectPresets.find((p) => p.key === key)
}

/** The sliders the portal shows, in order. */
export const effectKnobs: { key: keyof VoiceEffects; label: string; hint: string; min: number; max: number; step: number; unit?: string; with?: keyof VoiceEffects }[] = [
  { key: 'pitch', label: 'Pitch', hint: 'Up for small and cute, down for big.', min: -12, max: 12, step: 0.5, unit: 'semitones' },
  { key: 'warble', label: 'Warble', hint: 'A wobble in the pitch.', min: 0, max: 1, step: 0.05 },
  { key: 'robot', label: 'Robot', hint: 'Flattens the voice onto one note.', min: 0, max: 1, step: 0.05 },
  { key: 'robotHz', label: 'Robot note', hint: 'Low is a drone, high is a toy.', min: 60, max: 400, step: 5, unit: 'Hz', with: 'robot' },
  { key: 'ring', label: 'Metal', hint: 'A metallic ring under the voice.', min: 0, max: 1, step: 0.05 },
  { key: 'ringHz', label: 'Metal tone', hint: 'Low growls, high buzzes.', min: 20, max: 600, step: 5, unit: 'Hz', with: 'ring' },
  { key: 'shimmer', label: 'Shimmer', hint: 'A swirling double of the voice.', min: 0, max: 1, step: 0.05 },
  { key: 'crush', label: 'Crunch', hint: 'Old games console.', min: 0, max: 1, step: 0.05 },
  { key: 'tiny', label: 'Tiny speaker', hint: 'A small radio.', min: 0, max: 1, step: 0.05 },
  { key: 'echo', label: 'Echo', hint: 'One repeat, fading.', min: 0, max: 1, step: 0.05 },
  { key: 'reverb', label: 'Room', hint: 'A little space around it.', min: 0, max: 1, step: 0.05 },
]

/** True when the effects do nothing, so the speech service can skip them. */
export function effectsOff(e: VoiceEffects | null | undefined): boolean {
  return !e || (e.pitch === 0 && !e.warble && !e.robot && !e.ring && !e.shimmer && !e.crush && !e.echo && !e.reverb && !e.tiny && e.chirps === 'off')
}
