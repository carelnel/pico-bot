// An AI on a computer of your own: Ollama, or anything that speaks OpenAI's older chat format (LM
// Studio, llama.cpp, vLLM). Ollama is asked in its own language, because two things matter that the
// OpenAI format can't say: how much it may read (it cuts off after 4,096 tokens on most computers,
// and the robot's instructions with the day's details are easily that long), and that it shouldn't
// think out loud first (a small model can take a minute over that, and never get to the answer).
import { noUsage } from '../../shared/cost'
import type { Settings } from '../../shared/settings'
import type { Call, Raw } from './aiCall'
import { AiDown, lines, num, postJson, sse } from './aiCall'
import { settingsFor } from './settings'

/** The address as people type it, made whole: no slash at the end, "http://" when it was left out. */
export function localBase(url: string): string {
  const typed = url.trim().replace(/\/+$/, '')
  return !typed || /^https?:\/\//i.test(typed) ? typed : `http://${typed}`
}

export const localReady = (settings: Settings): boolean => Boolean(settings.ai.localUrl.trim() && settings.ai.localModel.trim())

export interface OllamaModel {
  name: string
  size?: number
  capabilities?: string[]
  /** Set for a model that Ollama passes on to its own cloud. */
  remote_host?: string
}

/** Ollama calls "gemma4" what is really "gemma4:latest". */
export const sameModel = (a: string, b: string): boolean => a.replace(/:latest$/, '') === b.replace(/:latest$/, '')

const withKey = (key: string): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {})
/** Where Ollama itself is, also when the address of its OpenAI side was typed. */
const ollamaRoot = (base: string) => base.replace(/\/v1$/, '')
/** Where the OpenAI side of any of them is. */
export const chatRoot = (base: string) => (/\/v\d+$/.test(base) ? base : `${base}/v1`)

/** Is it Ollama, and what does it have? Null for another kind of server. */
export async function ollamaModels(base: string, key = ''): Promise<OllamaModel[] | null> {
  const ask = async (path: string) => {
    const response = await fetch(`${ollamaRoot(base)}${path}`, { headers: withKey(key), signal: AbortSignal.timeout(4000) }).catch(() => null)
    return response?.ok ? ((await response.json().catch(() => null)) as Record<string, unknown> | null) : null
  }
  // (Others have copied one of the two, so it has to know both.)
  const [version, tags] = await Promise.all([ask('/api/version'), ask('/api/tags')])
  return typeof version?.version === 'string' && Array.isArray(tags?.models) ? (tags.models as OllamaModel[]) : null
}

const kinds = new Map<string, { at: number; ollama: boolean }>()
export async function isOllama(base: string, key = ''): Promise<boolean> {
  const known = kinds.get(base)
  if (known && Date.now() - known.at < (known.ollama ? 3600_000 : 60_000)) return known.ollama
  const ollama = (await ollamaModels(base, key)) !== null
  kinds.set(base, { at: Date.now(), ollama })
  return ollama
}

/** How long Ollama keeps the model in memory after an answer, so the next one doesn't wait for it to load. */
const KEEP = '30m'
/** More than any answer takes; a small model that gets stuck repeating itself is stopped here. */
const ENOUGH = 1000
const contexts = new Map<string, number>()

/**
 * How many tokens the model gets to read and write in. Changing it makes Ollama load the model again,
 * so it goes up in big steps and never back down.
 */
export function contextFor(model: string, chars: number, maxTokens: number): number {
  const need = Math.ceil(chars / 3.2) + maxTokens
  const size = Math.max([8192, 16384, 32768].find((n) => n >= need) ?? 65536, contexts.get(model) ?? 0)
  contexts.set(model, size)
  return size
}

/** Small models lose track of a long set of instructions: what goes wrong most often is said once more at the end. */
const reminder = '# Before you answer\nMost replies have an empty "actions" list. Add an action only when the last sentence you heard asks for that very thing. Keep "screen" empty unless the rules above ask for it. Answer what was just said, in words of your own.'

/** Leaves out what a thinking model writes between <think> and </think> before its answer. */
export function withoutThoughts(pass: (text: string) => void): (delta: string) => void {
  let start = ''
  let state: 'start' | 'thinking' | 'answer' = 'start'
  return (delta) => {
    if (state === 'answer') return pass(delta)
    start += delta
    if (state === 'start') {
      const seen = start.trimStart()
      if ('<think>'.startsWith(seen)) return
      state = seen.startsWith('<think>') ? 'thinking' : 'answer'
      if (state === 'answer') return pass(start)
    }
    const end = start.indexOf('</think>')
    if (end < 0) return
    state = 'answer'
    const rest = start.slice(end + 8).trimStart()
    if (rest) pass(rest)
  }
}

export async function callLocal(model: string, call: Call, settings: Settings): Promise<Raw> {
  if (!localReady(settings)) throw new AiDown('own_unset', 'local')
  const base = localBase(settings.ai.localUrl)
  const key = settings.ai.localKey
  const system = [call.prompt.stable, call.prompt.live, call.json ? reminder : ''].filter(Boolean).join('\n\n')
  const messages = [{ role: 'system', content: system }, ...call.messages]
  let text = ''
  let stop: Raw['stop'] = 'ok'
  let used = model
  const usage = noUsage()
  const got = withoutThoughts((delta) => {
    text += delta
    call.onText?.(delta)
  })
  // A model that isn't in memory yet has to be loaded first, which can take a while.
  const ask = (url: string, body: Record<string, unknown>) => postJson(url, key, body, call.signal, 'local', 90_000)
  try {
    if (await isOllama(base, key)) {
      const response = await ask(`${ollamaRoot(base)}/api/chat`, {
        model,
        messages,
        stream: true,
        think: false,
        keep_alive: KEEP,
        ...(call.json ? { format: call.json } : {}),
        options: { num_ctx: contextFor(model, messages.reduce((n, m) => n + m.content.length, 0), call.maxTokens), num_predict: call.json ? Math.min(ENOUGH, call.maxTokens) : call.maxTokens, ...(call.json ? { temperature: 0.4 } : {}) },
      })
      for await (const line of lines(response)) {
        const part = JSON.parse(line) as { model?: string; message?: { content?: string }; done_reason?: string; error?: string; prompt_eval_count?: number; eval_count?: number }
        if (part.error) throw new AiDown('error', 'local', part.error)
        if (part.message?.content) got(part.message.content)
        if (part.model) used = part.model
        if (part.done_reason === 'length') stop = 'cut'
        if (part.eval_count !== undefined) Object.assign(usage, { input: num(part.prompt_eval_count), output: num(part.eval_count) })
      }
    } else {
      const url = `${chatRoot(base)}/chat/completions`
      const plain = { model, messages, stream: true, stream_options: { include_usage: true }, max_tokens: call.maxTokens }
      const format = call.json ? { response_format: { type: 'json_schema', json_schema: { name: 'robot_reply', strict: true, schema: call.json } } } : {}
      // Not every server knows how to skip the thinking, and not every model knows reply formats: what
      // is refused is left out, and then we read whatever it writes.
      const response = await ask(url, { ...plain, ...format, reasoning_effort: 'none' }).catch(async (error) => {
        const refused = (e: unknown) => e instanceof AiDown && e.reason === 'error'
        if (!refused(error)) throw error
        return ask(url, { ...plain, ...format }).catch((again) => {
          if (!refused(again) || !call.json) throw again
          return ask(url, plain)
        })
      })
      for await (const event of sse(response)) {
        const problem = event.error as { message?: string } | string | undefined
        if (problem) throw new AiDown('error', 'local', typeof problem === 'string' ? problem : problem.message)
        const choice = (event.choices as { delta?: { content?: string | null }; finish_reason?: string }[] | undefined)?.[0]
        if (choice?.delta?.content) got(choice.delta.content)
        if (choice?.finish_reason === 'length') stop = 'cut'
        if (typeof event.model === 'string') used = event.model
        const u = event.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined
        if (u) Object.assign(usage, { input: num(u.prompt_tokens), output: num(u.completion_tokens) })
      }
    }
  } catch (error) {
    if (error instanceof AiDown) throw error
    if ((error as Error).name === 'TimeoutError') throw new AiDown('busy', 'local', 'it took too long to answer.')
    // The connection dropped part way through the answer.
    throw new AiDown('own_offline', 'local', error instanceof Error ? error.message : String(error))
  }
  // Silence would leave the robot standing there with its mouth open.
  if (!text.trim()) throw new AiDown('error', 'local', stop === 'cut' ? 'it spent all its time thinking and never got to an answer. Pick a model that can answer without thinking first.' : 'it sent an empty answer.')
  return { text, model: used, usage, stop }
}

const warmed = new Map<string, number>()

/**
 * Someone has begun to talk to a robot that thinks on a computer of your own: have Ollama load the
 * model while they speak. Does nothing when it is in memory already.
 */
export function warmLocal(robotId: string): void {
  const settings = settingsFor(robotId)
  const { provider, localUrl, localModel: model, localKey } = settings.ai
  if (provider !== 'local' || !localReady(settings)) return
  const base = localBase(localUrl)
  const id = `${base}|${model}`
  if (Date.now() - (warmed.get(id) ?? 0) < 60_000) return
  warmed.set(id, Date.now())
  void (async () => {
    if (!(await isOllama(base, localKey))) return
    await fetch(`${ollamaRoot(base)}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...withKey(localKey) },
      body: JSON.stringify({ model, messages: [], keep_alive: KEEP, options: { num_ctx: contextFor(model, 0, 0) } }),
      signal: AbortSignal.timeout(90_000),
    }).then((r) => r.body?.cancel())
  })().catch(() => { /* The question itself will say what is wrong. */ })
}
