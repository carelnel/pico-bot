// Reactions: the face, the chest and the arms doing one thing together, in step. An expression on
// its own is a picture; a reaction is a little scene: the eyes widen, the chest sparkles, an arm
// comes up, and then it settles. The robot plays them by itself (the firmware gets this list in
// moves_data.py), so the timing between the parts doesn't depend on the Wi-Fi.
import type { ExpressionKey, GestureKey } from './face'
import type { EyeMoveKey } from './life'

export interface ReactionStep {
  /** Milliseconds from the start. */
  at: number
  face?: ExpressionKey
  /** Stretches the change of face (256 = the usual speed, 1024 = four times as long). */
  slow?: number
  chest?: string
  gesture?: Exclude<GestureKey, 'none'>
  eyes?: EyeMoveKey
}

export interface Reaction {
  key: string
  label: string
  emoji: string
  blurb: string
  /** How long the whole thing takes; then it goes back to how it was. */
  ms: number
  steps: ReactionStep[]
}

export const reactions = [
  { key: 'hello', label: 'Hello!', emoji: '👋', blurb: 'Spots you, lights up and waves.', ms: 3400, steps: [{ at: 0, face: 'surprised', chest: 'sparkle' }, { at: 520, face: 'happy', chest: 'happy', gesture: 'wave' }] },
  { key: 'pat', label: 'Pat', emoji: '🤗', blurb: 'What a tap on its head does: a happy wriggle.', ms: 2800, steps: [{ at: 0, face: 'happy', chest: 'happy', gesture: 'giggle' }] },
  { key: 'yes', label: 'Yes', emoji: '👍', blurb: 'Nods with its eyes.', ms: 1500, steps: [{ at: 0, face: 'happy', eyes: 'nod', chest: 'check' }] },
  { key: 'no', label: 'No', emoji: '🙅', blurb: 'Shakes its eyes from side to side.', ms: 1500, steps: [{ at: 0, eyes: 'shake' }] },
  { key: 'startle', label: 'Startled', emoji: '😳', blurb: 'Jumps, looks both ways, settles.', ms: 2600, steps: [{ at: 0, face: 'surprised', gesture: 'startle', chest: 'warning' }, { at: 700, face: 'scared', eyes: 'dart' }, { at: 1900, face: 'neutral' }] },
  { key: 'cheer', label: 'Hooray', emoji: '🎉', blurb: 'Star eyes, fireworks on its chest, arms in the air.', ms: 3600, steps: [{ at: 0, face: 'excited', chest: 'firework', gesture: 'cheer' }] },
  { key: 'giggle', label: 'Giggle', emoji: '😄', blurb: 'A wink, then a shake of the shoulders.', ms: 2600, steps: [{ at: 0, face: 'wink' }, { at: 450, face: 'happy', chest: 'happy', gesture: 'giggle' }] },
  { key: 'shrug', label: 'Shrug', emoji: '🤷', blurb: 'No idea: puzzled eyes, both arms up a little.', ms: 2400, steps: [{ at: 0, face: 'confused', gesture: 'shrug' }] },
  { key: 'ponder', label: 'Ponder', emoji: '🤔', blurb: 'Looks up and away while it thinks about it.', ms: 2400, steps: [{ at: 0, face: 'thinking', eyes: 'ponder', chest: 'thinking' }] },
  { key: 'eyeroll', label: 'Eye roll', emoji: '🙄', blurb: 'Unimpressed.', ms: 2200, steps: [{ at: 0, face: 'bored' }, { at: 350, eyes: 'roll' }] },
  { key: 'sulk', label: 'Sulk', emoji: '😞', blurb: 'Eyes down, arms down, a sad little chest.', ms: 3600, steps: [{ at: 0, face: 'sad', slow: 512, chest: 'sad', gesture: 'droop', eyes: 'dip' }, { at: 3000, gesture: 'center' }] },
  { key: 'swoon', label: 'Swoon', emoji: '😍', blurb: 'Heart eyes and a heart on its chest.', ms: 3000, steps: [{ at: 0, face: 'love', chest: 'love', gesture: 'giggle' }] },
  { key: 'yawn', label: 'Yawn', emoji: '🥱', blurb: 'Eyes droop slowly, a long stretch, and back.', ms: 4200, steps: [{ at: 0, face: 'bored', slow: 768 }, { at: 900, face: 'sleepy', slow: 768, gesture: 'stretch', chest: 'sleeping' }, { at: 3300, face: 'neutral', slow: 512 }] },
  { key: 'wake', label: 'Wake up', emoji: '🌅', blurb: 'Eyes open slowly, a stretch, then a smile.', ms: 3400, steps: [{ at: 0, face: 'bored', slow: 1024, gesture: 'stretch' }, { at: 1500, face: 'surprised' }, { at: 2100, face: 'happy', chest: 'happy' }] },
] as const satisfies readonly Reaction[]

export type ReactionKey = (typeof reactions)[number]['key']
export const reactionKeys = reactions.map((r) => r.key) as unknown as [ReactionKey, ...ReactionKey[]]

export function reaction(key: string | null | undefined): Reaction | undefined {
  return reactions.find((r) => r.key === key)
}
