// Why the robot answered the way it did: kept with every conversation, and shown under it.
import { voiceCommands } from './commands'

export interface TalkTrace {
  /** Who answered: a built-in command, one of your own, the AI, or the robot itself because the AI couldn't. */
  by: 'command' | 'own' | 'ai' | 'system'
  /** How it came to listen: the talk button, the wake word, by itself after its last answer, a phone's microphone (Remote), or it was typed. */
  how?: 'button' | 'word' | 'followup' | 'phone' | 'typed'
  /** The built-in commands that were done. */
  commands?: string[]
  /** How a command was recognised: exact, respelled, sound, follow-up. */
  via?: string
  /** The phrase of your own command. */
  own?: string
  /** The sentence after your corrections. */
  understoodAs?: string
  /** The command was clear, but it couldn't do it ("remind me", without a time). */
  confused?: boolean
  whisper?: string
  /** The silence it waited for before it took it that you had finished. */
  pauseMs?: number
  /** From then until Whisper had the words. */
  hearMs?: number
  /** From the words to the first sentence of the answer. */
  thinkMs?: number
  /** From that sentence to its voice. */
  voiceMs?: number
  ai?: { provider: string; model: string; cents?: number | null; instead?: boolean }
  searches?: number
  /** Why the AI couldn't answer. */
  problem?: string
}

const titleOf = (key: string) => voiceCommands.find((c) => c.key === key)?.title ?? (key === 'game_answer' ? 'An answer in a game' : key === 'look_up' ? 'Looking something up' : key.replace(/_/g, ' '))
const viaWords: Record<string, string> = { exact: 'It knew the sentence as it is.', respelled: 'It put a misheard word right first.', sound: 'It went by how the sentence sounded.', 'follow-up': 'It carried on from what you said before.' }
const howWords: Record<NonNullable<TalkTrace['how']>, string> = { button: 'You pressed a button', word: 'It heard the wake word', followup: 'It was still listening after its last answer', phone: 'You spoke into your phone, on Remote', typed: 'It was typed' }
const provider = (key: string) => (key === 'anthropic' ? 'Claude' : key === 'openai' ? 'OpenAI' : key === 'local' ? 'Your own AI' : key)

export const howIt = (t: TalkTrace): string => (t.how ? howWords[t.how] : '')

/** Who answered and how it got there, in a sentence or two. */
export function whyWords(t: TalkTrace): string {
  const done = (t.commands ?? []).map((k) => `“${titleOf(k)}”`).join(', then ')
  if (t.by === 'own') return `Your own command “${t.own ?? ''}” answered. Those come before everything else.`
  if (t.by === 'command') return `Built-in command: ${done}. ${t.confused ? 'It couldn\'t do it with what you said.' : viaWords[t.via ?? ''] ?? ''}`.trim()
  if (t.by === 'system') return `No command matched, and the AI couldn't answer.${t.problem ? ` ${t.problem}` : ''}`
  const model = t.ai ? `${provider(t.ai.provider)} (${t.ai.model})` : 'The AI'
  return `No command matched, so ${model} answered${t.ai?.instead ? ', because the AI you chose couldn\'t' : ''}.${done ? ` It also used ${done}.` : ''}${t.searches ? ` It searched the web ${t.searches === 1 ? 'once' : `${t.searches} times`}.` : ''}`
}

/** The steps between the end of your sentence and the start of its answer, longest one marked. */
export function whySteps(t: TalkTrace): { label: string; ms: number; slowest: boolean }[] {
  const steps = [
    { label: 'Waiting to be sure you had finished', ms: t.pauseMs },
    { label: `Turning your voice into words${t.whisper ? ` (Whisper ${t.whisper})` : ''}`, ms: t.hearMs },
    { label: t.by === 'ai' ? 'The AI\'s first sentence' : 'Working out the answer', ms: t.thinkMs },
    { label: 'Making its voice', ms: t.voiceMs },
  ].filter((s): s is { label: string; ms: number } => typeof s.ms === 'number' && s.ms >= 0)
  const most = Math.max(0, ...steps.map((s) => s.ms))
  return steps.map((s) => ({ ...s, slowest: s.ms === most && most > 0 }))
}
export const whyTotal = (t: TalkTrace): number => whySteps(t).reduce((n, s) => n + s.ms, 0)
