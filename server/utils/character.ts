// Who a robot is right now: its personality, its voice, and the lines it says in its own words.
import { greetingFor, spokenDate, spokenTime } from '../../shared/commands'
import { zonedDate } from '../../shared/clock'
import { defaultEffects, effectPreset } from '../../shared/effects'
import type { VoiceEffects } from '../../shared/effects'
import type { Personality } from '../../shared/personality'
import { fillTemplate, speechify } from '../../shared/personality'
import { defaultReplies } from '../../shared/replies'
import { gestureKeys } from '../../shared/face'
import { pickFresh } from '../../shared/look'
import { getPersonality } from './personality'
import { demoForId } from './demo'
import { conversations } from './robots'
import { settingsFor, timeZone } from './settings'

/** The personality a robot has. */
export const personalityFor = (robotId: string | null): Promise<Personality> => getPersonality(settingsFor(robotId).ai.personality)

export interface RobotVoice {
  voice: string
  speaker: number
  speed: number
  effects: VoiceEffects
}

/**
 * The voice a robot speaks in. A personality can bring a voice and effects of its own; those are used
 * unless that is switched off for this robot (which picking a voice for it by hand does).
 */
export async function voiceFor(robotId: string | null, personality?: Personality): Promise<RobotVoice> {
  const { voice } = settingsFor(robotId)
  const p = personality ?? (await personalityFor(robotId))
  const brought = voice.personalityVoice ? p.voice : undefined
  const preset = voice.personalityEffects ? effectPreset(p.effects) : undefined
  return {
    voice: brought || voice.ttsVoice,
    speaker: brought ? 0 : voice.speaker,
    speed: Math.min(2, Math.max(0.5, voice.speed * (p.speed ?? 1))),
    effects: preset?.effects ?? voice.effects ?? defaultEffects,
  }
}

export const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]!

export type Vars = Record<string, string | number | undefined>

/** A line from the personality; one it doesn't have comes from the plain lines, then from Pico. */
export async function line(p: Personality, key: string, vars: Vars): Promise<string> {
  let options = p.replies[key]
  if (!options?.length) options = defaultReplies[key]
  if (!options?.length) options = (await getPersonality('pico')).replies[key]
  if (!options?.length) return ''
  // Not the line it said the last time or two: the same joke twice in a row gives the game away.
  const id = `${p.id}:${key}`
  const recent = saidLately.get(id) ?? []
  const chosen = pickFresh(options, recent)
  saidLately.set(id, [...recent, chosen].slice(-Math.min(4, Math.max(1, options.length - 1))))
  return fillTemplate(chosen, vars)
}
const saidLately = new Map<string, string[]>()

/** A line, tidied for the speaker, with any *gesture* in it taken out. */
export async function spoken(p: Personality, key: string, vars: Vars, maxSentences = 6): Promise<{ text: string; gesture?: string }> {
  return speechify(await line(p, key, vars), { gestures: gestureKeys, maxSentences })
}

/**
 * Whether a robot takes whoever is talking for its owner, and may call them by name. Not in a shared
 * room (the switch on the Brain page), and not in a demo, where it is among other people.
 */
export const knowsWho = (robotId: string | null, settings = settingsFor(robotId)): boolean => settings.ai.callByName && !demoForId(robotId, settings).on

/** `as`: without a robot (the portal's own chat), whose settings to go by. */
export function baseVars(p: Personality, robotId: string | null, as: string | null = robotId): Vars {
  const settings = settingsFor(as)
  const { ai } = settings
  const now = zonedDate(timeZone(settings))
  return {
    name: ai.robotName,
    ...(knowsWho(as, settings) ? { owner: ai.ownerName || p.owner } : { owner: ai.ownerName || 'my owner', stranger: p.owner }),
    greeting: greetingFor(now),
    time: spokenTime(now),
    date: spokenDate(now),
    persona: p.name,
    last: robotId ? conversations(robotId, 1)[0]?.reply : undefined,
  }
}

/** "a, b and c". */
export const listWords = (items: string[], joiner = 'and'): string => (items.length > 1 ? `${items.slice(0, -1).join(', ')} ${joiner} ${items.at(-1)}` : items[0] ?? '')
