// The robot's brain: Claude (Anthropic) or OpenAI. Every reply comes back as JSON with what to say
// and how to look while saying it, so the face, chest and arms can match the words.
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { chestKeys } from '../../shared/chest'
import { expressionKeys, expressions, gestureKeys } from '../../shared/face'
import type { Personality } from '../../shared/personality'
import { fillTemplate, speechify } from '../../shared/personality'
import type { Settings } from '../../shared/settings'
import { defaultPersona } from '../../shared/settings'
import { agendaForPrompt, upcomingEvents } from './calendar'
import { getPersonality, houseRules } from './personality'
import { conversations } from './robots'
import { getSettings, timeZone } from './settings'
import { getWeather, weatherForPrompt } from './weather'

export const replySchema = z.object({
  say: z.string(),
  expression: z.enum(expressionKeys),
  chest: z.enum(chestKeys),
  gesture: z.enum(gestureKeys),
})
export type AiReply = z.infer<typeof replySchema>

const jsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['say', 'expression', 'chest', 'gesture'],
  properties: {
    say: { type: 'string', description: 'What the robot says out loud. Short, spoken style, no markdown or emoji.' },
    expression: { type: 'string', enum: [...expressionKeys], description: `The face to show while speaking: ${expressions.map((e) => `${e.key} (${e.use})`).join(', ')}.` },
    chest: { type: 'string', enum: [...chestKeys], description: 'The chest LED animation to show after speaking. Use a weather icon when talking about weather.' },
    gesture: { type: 'string', enum: [...gestureKeys], description: 'A small body movement that fits the mood, or none.' },
  },
} as const

/** The models that take Anthropic's server-side fallback, which re-runs a declined request on another model. */
const fallbackModels = new Set(['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-2', 'claude-fable-5-1'])

export const anthropicModels = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (smartest everyday model)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (fast and capable)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest, cheapest)' },
]

async function systemPrompt(settings: Settings, personality: Personality, notes: string[]): Promise<string> {
  const { ai } = settings
  const vars = { name: ai.robotName, owner: ai.ownerName || `your owner (call them "${personality.owner}")` }
  const extra = notes.map((n) => n.trim()).filter((n) => n && n !== defaultPersona)
  const parts = [
    `You are a character, not an assistant: ${ai.robotName}, a small desk robot with a round screen face, an LED heart on its chest and little arms. Here is who you are and how you talk. Stay in character in every reply.`,
    fillTemplate(personality.prompt, vars),
    `# Rules for talking (they apply to every character)\n${await houseRules()}`,
    ...(extra.length ? [`# Notes from your owner\n${extra.join('\n\n')}`] : []),
    `Your name is ${ai.robotName}.${ai.ownerName ? ` Your owner is called ${ai.ownerName}.` : ''}`,
    `It is ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: timeZone() }).format(new Date())} (local time).`,
    'You hear people through a microphone, so the text you get may have small transcription mistakes; guess sensibly.',
    'Reply with JSON only: "say" (what you speak), "expression" (your face), "chest" (your chest LEDs) and "gesture" (a little movement).',
  ]
  if (ai.useWeather) {
    try {
      const report = await getWeather()
      if (report) parts.push(weatherForPrompt(report))
    } catch {
      parts.push('The weather service is not answering right now.')
    }
  }
  if (ai.useCalendar && settings.calendar.enabled) {
    const { events } = await upcomingEvents()
    parts.push(agendaForPrompt(events))
  }
  return parts.join('\n\n')
}

/** Reads the model's JSON reply. A reply that isn't quite right still has words worth saying. */
export function parseReply(text: string): AiReply {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  let data: unknown
  try {
    data = JSON.parse(start >= 0 && end > start ? text.slice(start, end + 1) : text)
  } catch {
    data = null
  }
  const parsed = replySchema.safeParse(data)
  if (parsed.success) return parsed.data
  const loose = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  const say = typeof loose.say === 'string' && loose.say.trim() ? loose.say : text.replace(/[{}"]/g, '').trim() || 'Hmm, I lost my words there.'
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback)
  return {
    say,
    expression: pick(loose.expression, expressionKeys, 'neutral'),
    chest: pick(loose.chest, chestKeys, 'speaking'),
    gesture: pick(loose.gesture, gestureKeys, 'none'),
  }
}

type Turn = { role: 'user' | 'assistant'; content: string }

/**
 * Asks the AI, in character. `personality` defaults to the shared one; `notes` are extra notes from
 * the owner (the Brain page, and a robot's own). The words come back tidied for speaking.
 */
export async function askAi(robotId: string | null, heard: string, opts: { personality?: Personality; notes?: string[] } = {}): Promise<AiReply> {
  const reply = await askAiRaw(robotId, heard, opts)
  const spoken = speechify(reply.say, { gestures: gestureKeys })
  return { ...reply, say: spoken.text, gesture: reply.gesture === 'none' && spoken.gesture ? (spoken.gesture as AiReply['gesture']) : reply.gesture }
}

async function askAiRaw(robotId: string | null, heard: string, opts: { personality?: Personality; notes?: string[] }): Promise<AiReply> {
  const settings = getSettings()
  const { ai } = settings
  const history: Turn[] = []
  if (robotId && ai.rememberTurns > 0) {
    for (const c of conversations(robotId, ai.rememberTurns).reverse()) {
      history.push({ role: 'user', content: c.heard }, { role: 'assistant', content: JSON.stringify({ say: c.reply, expression: c.expression ?? 'neutral', chest: 'speaking', gesture: 'none' }) })
    }
  }
  const personality = opts.personality ?? (await getPersonality(ai.personality))
  const system = await systemPrompt(settings, personality, opts.notes ?? [ai.persona])
  const messages: Turn[] = [...history, { role: 'user', content: heard }]

  if (ai.provider === 'none') {
    return { say: 'My AI brain is switched off. You can turn it on in the portal under AI.', expression: 'sleepy', chest: 'warning', gesture: 'none' }
  }

  if (ai.provider === 'anthropic') {
    const apiKey = ai.anthropicKey || process.env.ANTHROPIC_API_KEY
    if (!apiKey) throw createError({ statusCode: 400, statusMessage: 'No Claude API key yet. Add one on the AI page of the portal.' })
    const client = new Anthropic({ apiKey })
    const model = ai.anthropicModel || 'claude-opus-5-5'
    try {
      const response = await client.beta.messages.create({
        model,
        max_tokens: 2000,
        system,
        messages,
        // A desk companion should answer quickly; low effort keeps the wait short.
        output_config: { effort: 'low', format: { type: 'json_schema', schema: jsonSchema } },
        ...(fallbackModels.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      })
      if (response.stop_reason === 'refusal') {
        return { say: 'Hmm, that\'s not something I can help with. Ask me something else?', expression: 'sad', chest: 'warning', gesture: 'none' }
      }
      const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
      return parseReply(text)
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError) throw createError({ statusCode: 400, statusMessage: 'Claude didn\'t accept the API key. Check it on the AI page.' })
      if (error instanceof Anthropic.RateLimitError) throw createError({ statusCode: 429, statusMessage: 'Claude says we\'re asking too often. Try again in a minute.' })
      if (error instanceof Anthropic.APIError) throw createError({ statusCode: 502, statusMessage: `Claude couldn't answer: ${error.message}` })
      throw error
    }
  }

  const apiKey = ai.openaiKey || process.env.OPENAI_API_KEY
  if (!apiKey) throw createError({ statusCode: 400, statusMessage: 'No OpenAI API key yet. Add one on the AI page of the portal.' })
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: ai.openaiModel || 'gpt-5-mini',
      messages: [{ role: 'system', content: system }, ...messages],
      response_format: { type: 'json_schema', json_schema: { name: 'robot_reply', strict: true, schema: jsonSchema } },
    }),
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null)
  if (!response) throw createError({ statusCode: 502, statusMessage: 'OpenAI didn\'t answer. Is the server online?' })
  const data = (await response.json()) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } }
  if (!response.ok) throw createError({ statusCode: 502, statusMessage: `OpenAI couldn't answer: ${data.error?.message ?? response.status}` })
  return parseReply(data.choices?.[0]?.message?.content ?? '{}')
}
