// The robot's brain: Claude (Anthropic) or OpenAI. Every reply comes back as JSON with what to say
// and how to look while saying it, so the face, chest and arms can match the words.
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { chestKeys } from '../../shared/chest'
import { chestWhen } from '../../shared/usage'
import { expressionKeys, expressions, gestureKeys } from '../../shared/face'
import type { Personality } from '../../shared/personality'
import { fillTemplate, speechify } from '../../shared/personality'
import type { Settings } from '../../shared/settings'
import { defaultPersona } from '../../shared/settings'
import { agendaForPrompt, upcomingEvents } from './calendar'
import { zonedDate } from '../../shared/clock'
import { spokenWhen } from '../../shared/when'
import { getPersonality, houseRules } from './personality'
import { moodFor } from './quirks'
import { listItems, memories, pendingReminders, toWallClock } from './reminders'
import { conversations, getRobot } from './robots'
import { getSettings, timeZone } from './settings'
import { getWeather, weatherForPrompt } from './weather'

export const actionTypes = ['reminder', 'alarm', 'timer', 'calendar_event', 'shopping_add', 'todo_add', 'remember'] as const

/** Something the AI does besides talking: it can set a reminder or jot a note when that is what was asked. */
export const actionSchema = z.object({
  type: z.enum(actionTypes),
  text: z.string(),
  /** Local date and time, like 2026-12-24T15:30, or empty. */
  when: z.string(),
  /** Minutes from now (reminder, alarm, timer), or how long an event lasts. 0 when not used. */
  minutes: z.number(),
})
export type AiAction = z.infer<typeof actionSchema>

export const replySchema = z.object({
  say: z.string(),
  expression: z.enum(expressionKeys),
  chest: z.enum(chestKeys),
  gesture: z.enum(gestureKeys),
  actions: z.array(actionSchema).default([]),
})
export type AiReply = z.infer<typeof replySchema>

const jsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['say', 'expression', 'chest', 'gesture', 'actions'],
  properties: {
    say: { type: 'string', description: 'What the robot says out loud. Short, spoken style, no markdown or emoji.' },
    expression: { type: 'string', enum: [...expressionKeys], description: `The face to show while speaking: ${expressions.map((e) => `${e.key} (${e.use})`).join(', ')}.` },
    chest: { type: 'string', enum: [...chestKeys], description: `The 8x8 chest drawing to show after speaking. Pick one that fits what you said: ${chestKeys.filter((k) => !['listening', 'speaking', 'startup', 'wifi'].includes(k)).map((k) => `${k} (${(chestWhen[k] ?? '').replace(/\.$/, '').toLowerCase()})`).join('; ')}.` },
    gesture: { type: 'string', enum: [...gestureKeys], description: 'A small arm movement that fits the mood: wave (hello, goodbye), flap (pleased), cheer (celebrating), dance, droop (sad, sorry, tired). Use none for plain answers.' },
    actions: {
      type: 'array',
      description: 'Things to actually do, only when the person asked for them. Usually empty.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'text', 'when', 'minutes'],
        properties: {
          type: { type: 'string', enum: [...actionTypes] },
          text: { type: 'string', description: 'What to be reminded of, the timer or alarm name, the event title, the item(s) for the list, or the fact to remember.' },
          when: { type: 'string', description: 'Local date and time as YYYY-MM-DDTHH:MM for a reminder, alarm or event at a set time. Empty otherwise.' },
          minutes: { type: 'number', description: 'Minutes from now for a reminder or timer given as a delay; for an event, how long it lasts. 0 when not used.' },
        },
      },
    },
  },
} as const

/** The models that take Anthropic's server-side fallback, which re-runs a declined request on another model. */
const fallbackModels = new Set(['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-2', 'claude-fable-5-1'])

export const anthropicModels = [
  { id: 'claude-opus-5-6', label: 'Claude Opus 5.6 (smartest everyday model)' },
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6 (fast and capable)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest, cheapest)' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (previous)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (previous)' },
]

/** What the robot is keeping track of, so the AI can answer "what did I ask you to remind me about?". */
function ownNotes(robotId: string | null): string[] {
  const parts: string[] = []
  const now = zonedDate(timeZone())
  const facts = memories().slice(0, 30)
  if (facts.length) parts.push(`# Things you were asked to remember\n${facts.map((m) => `- ${m.text}`).join('\n')}`)
  const pending = pendingReminders().filter((r) => !r.robotId || r.robotId === robotId).slice(0, 12)
  if (pending.length) {
    parts.push(`# Reminders, alarms and timers you are keeping\n${pending.map((r) => `- ${r.kind}${r.text ? ` "${r.text}"` : ''}: ${spokenWhen(toWallClock(new Date(r.dueAt)), now)}${r.repeat ? ` (${r.repeat})` : ''}`).join('\n')}`)
  }
  for (const list of ['shopping', 'todo']) {
    const items = listItems(list).slice(0, 25)
    if (items.length) parts.push(`# The ${list === 'todo' ? 'to-do' : 'shopping'} list\n${items.map((i) => `- ${i.text}`).join('\n')}`)
  }
  return parts
}

async function systemPrompt(settings: Settings, personality: Personality, notes: string[], robotId: string | null): Promise<string> {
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
    'Reply with JSON only: "say" (what you speak), "expression" (your face), "chest" (your chest LEDs), "gesture" (a little movement) and "actions".',
    'You can really do a few things, through "actions": set a reminder, an alarm or a timer, put an event in your own calendar, add to the shopping or to-do list, and remember a fact about your owner. Add an action only when the person clearly asks for it, and say in your own words that you did it. For a time of day use "when" in local time; for "in twenty minutes" use "minutes". If a time is needed and you can\'t tell which, ask instead of guessing. Leave "actions" empty otherwise. You cannot cancel or change things this way; tell them to say "cancel my reminder" or use the portal.',
    ...ownNotes(robotId),
  ]
  if (robotId && settings.quirks.enabled) {
    try {
      const mood = moodFor(getRobot(robotId), settings)
      parts.push(`Your mood right now: ${mood.label} (${mood.why}). Let it colour how you talk a little; don't announce it unless asked.`)
    } catch {
      // A robot that was just removed has no mood.
    }
  }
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
  const actions = z.array(actionSchema).safeParse((data as { actions?: unknown } | null)?.actions)
  const loose = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  const say = typeof loose.say === 'string' && loose.say.trim() ? loose.say : text.replace(/[{}"]/g, '').trim() || 'Hmm, I lost my words there.'
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback)
  return {
    say,
    expression: pick(loose.expression, expressionKeys, 'neutral'),
    chest: pick(loose.chest, chestKeys, 'speaking'),
    gesture: pick(loose.gesture, gestureKeys, 'none'),
    actions: actions.success ? actions.data : [],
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
      history.push({ role: 'user', content: c.heard }, { role: 'assistant', content: JSON.stringify({ say: c.reply, expression: c.expression ?? 'neutral', chest: 'speaking', gesture: 'none', actions: [] }) })
    }
  }
  const personality = opts.personality ?? (await getPersonality(ai.personality))
  const system = await systemPrompt(settings, personality, opts.notes ?? [ai.persona], robotId)
  const messages: Turn[] = [...history, { role: 'user', content: heard }]

  if (ai.provider === 'none') {
    return { say: 'My AI brain is switched off. You can turn it on in the portal under AI.', expression: 'sleepy', chest: 'warning', gesture: 'none', actions: [] }
  }

  if (ai.provider === 'anthropic') {
    const apiKey = ai.anthropicKey || process.env.ANTHROPIC_API_KEY
    if (!apiKey) throw createError({ statusCode: 400, statusMessage: 'No Claude API key yet. Add one on the AI page of the portal.' })
    const client = new Anthropic({ apiKey })
    const model = ai.anthropicModel || 'claude-opus-5-6'
    try {
      const ask = () => client.beta.messages.create({
        model,
        max_tokens: 2000,
        system,
        messages,
        // A desk companion should answer quickly; low effort keeps the wait short.
        output_config: { effort: 'low', format: { type: 'json_schema', schema: jsonSchema } },
        ...(fallbackModels.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      })
      let response = await ask()
      // Now and then the newest models stop without matching the reply format; asking again usually works.
      if ((response.stop_reason as string) === 'schema_enforcement_failed') response = await ask()
      if ((response.stop_reason as string) === 'schema_enforcement_failed') {
        return { say: 'Hmm, I lost my words there. Say that again?', expression: 'confused', chest: 'warning', gesture: 'none', actions: [] }
      }
      if (response.stop_reason === 'refusal') {
        return { say: 'Hmm, that\'s not something I can help with. Ask me something else?', expression: 'sad', chest: 'warning', gesture: 'none', actions: [] }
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
