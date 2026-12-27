// What asking an AI comes down to, whichever one it is: the question, the answer, what can go wrong,
// and reading an answer while it is still being written.
import type { Usage } from '../../shared/cost'

export type Turn = { role: 'user' | 'assistant'; content: string }

export interface Prompt {
  /** The part that is the same from one sentence to the next, so it can be cached. */
  stable: string
  /** The part that changes: the time, the weather, what it is keeping track of. */
  live: string
}

export interface Call {
  prompt: Prompt
  messages: Turn[]
  /** The reply format (a JSON schema); without it the answer is plain text. */
  json: Record<string, unknown> | null
  maxTokens: number
  onText?: (delta: string) => void
  signal?: AbortSignal
}

export interface Raw {
  text: string
  model: string
  usage: Usage
  stop: 'ok' | 'refusal' | 'format' | 'cut'
}

export type Provider = 'anthropic' | 'openai' | 'local'

export type DownReason = 'off' | 'no_key' | 'bad_key' | 'offline' | 'own_offline' | 'own_unset' | 'busy' | 'budget' | 'error'

/** The AI could not be asked, and why, so the robot can say something that helps. */
export class AiDown extends Error {
  reason: DownReason
  provider: string
  constructor(reason: DownReason, provider: string, detail = '') {
    super(detail || reason)
    this.reason = reason
    this.provider = provider
  }
}

/** An answer that arrives a line at a time. */
export async function* lines(response: Response): AsyncGenerator<string> {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let at: number
    while ((at = buffer.search(/\r?\n/)) >= 0) {
      const line = buffer.slice(0, at).trim()
      buffer = buffer.slice(at).replace(/^\r?\n/, '')
      if (line) yield line
    }
  }
  if (buffer.trim()) yield buffer.trim()
}

/** Reads a stream of server-sent events: each `data:` line, parsed. */
export async function* sse(response: Response): AsyncGenerator<Record<string, unknown>> {
  for await (const line of lines(response)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') continue
    try {
      yield JSON.parse(data) as Record<string, unknown>
    } catch {
      // A line that isn't JSON is a comment or a keep-alive.
    }
  }
}

/** Asks an AI, and says in our own terms what went wrong when it doesn't answer. */
export async function postJson(url: string, apiKey: string, body: Record<string, unknown>, signal?: AbortSignal, who: Provider = 'openai', waitMs = 45_000): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(apiKey && apiKey !== 'none' ? { authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([AbortSignal.timeout(waitMs), signal]) : AbortSignal.timeout(waitMs),
    })
  } catch (error) {
    if (who === 'local' && (error as Error).name === 'TimeoutError') throw new AiDown('busy', who, 'it took too long to answer.')
    throw new AiDown(who === 'local' ? 'own_offline' : 'offline', who)
  }
  if (response.ok && response.body) return response
  let message = `error ${response.status}`
  try {
    const data = (await response.json()) as { error?: { message?: string } | string }
    message = (typeof data.error === 'string' ? data.error : data.error?.message) ?? message
  } catch {
    /* not JSON */
  }
  if (response.status === 401 || response.status === 403) throw new AiDown('bad_key', who, message)
  if (response.status === 429 || response.status >= 500) throw new AiDown('busy', who, message)
  throw new AiDown('error', who, message)
}

export const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
