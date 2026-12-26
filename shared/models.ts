import type { Settings } from './settings'

/** What the portal and the robot call each AI. */
export const aiName = (provider: string): string => (provider === 'openai' ? 'OpenAI' : provider === 'local' ? 'your own AI' : 'Claude')

/** The model a robot thinks with. Empty when none is picked. */
export const chosenModel = (ai: Settings['ai']): string => (ai.provider === 'openai' ? ai.openaiModel : ai.provider === 'local' ? ai.localModel : ai.anthropicModel)

/** The AI models an account (or a server of your own) can use right now. */
export interface ModelList {
  models: { id: string; label: string }[]
  /** Asked just now, or the short list that comes with this version, and why. */
  live: boolean
  problem: string
}

/** What a try of your own AI came to. */
export interface LocalCheck {
  ok: boolean
  problem: string
  /** What it answered to "What do you think about clouds?". */
  say: string
  /** Did it keep to the form that carries the face and the gestures? */
  form: boolean
  /** Until the first sentence, with the model already loaded: what you wait for in a conversation. */
  firstMs: number
  ollama: boolean
}
