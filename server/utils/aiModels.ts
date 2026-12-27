// Which AI models can be picked: asked from Claude, OpenAI or your own server, so a model that came
// out after this version of the portal is there too.
import Anthropic from '@anthropic-ai/sdk'
import type { ModelList } from '../../shared/models'
import { anthropicModels, openaiModels } from './ai'
import type { Provider } from './aiCall'
import type { OllamaModel } from './localAi'
import { chatRoot, localBase, ollamaModels } from './localAi'
import { getSettings } from './settings'

const KEEP_MS = 10 * 60_000
const cache = new Map<string, { at: number; list: ModelList }>()

/** The saved key goes to the address it was saved for, and nowhere else: one that was only typed gets none. */
export function localKeyFor(own: string): string {
  const { localUrl, localKey } = getSettings().ai
  return localBase(own) === localBase(localUrl) ? localKey : ''
}

/** One of Ollama's models, with what you want to know when picking: how big it is, and whether it is at home at all. */
const ollamaLabel = (m: OllamaModel) => `${m.name}${m.remote_host ? ' (runs in Ollama\'s cloud, not at home)' : m.size ? ` (${(m.size / 1e9).toFixed(1)} GB)` : ''}`

/** OpenAI lists everything it has: pictures, speech and search tools as well as the models that chat. */
export function chats(id: string): boolean {
  return /^(gpt-|chatgpt-|o\d)/.test(id) && !/(audio|realtime|image|transcribe|tts|instruct|embedding|moderation|search|codex|deep-research|vision|live|video)/.test(id)
}

async function openaiList(base: string, key: string): Promise<{ id: string; created?: number }[]> {
  const response = await fetch(`${base}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error(response.status === 401 ? 'The API key was refused.' : `It answered ${response.status}.`)
  const data = (await response.json()) as { data?: { id?: unknown; created?: number }[] }
  if (!Array.isArray(data.data)) throw new Error('It sent something that isn\'t a list of models.')
  return data.data.filter((m): m is { id: string; created?: number } => typeof m.id === 'string' && m.id.length <= 200)
}

/** Every chat model of one provider. `own`: the address of your own AI as it stands on the page, saved or not. */
export async function aiModels(provider: Provider, own = ''): Promise<ModelList> {
  const { ai } = getSettings()
  own = provider === 'local' ? localBase(own) : ''
  const fixed = provider === 'anthropic' ? anthropicModels : provider === 'openai' ? openaiModels : []
  const key = provider === 'local' ? localKeyFor(own) : provider === 'anthropic' ? ai.anthropicKey || process.env.ANTHROPIC_API_KEY || '' : ai.openaiKey || process.env.OPENAI_API_KEY || ''
  if (provider === 'local' && !own) return { models: [], live: false, problem: 'Fill in its address first.' }
  if (provider !== 'local' && !key) return { models: fixed, live: false, problem: 'Save an API key first and every model of your account is listed here.' }
  const id = `${provider}|${own}|${key.slice(-8)}`
  const known = cache.get(id)
  if (known && Date.now() - known.at < KEEP_MS) return known.list
  try {
    let models: ModelList['models']
    if (provider === 'anthropic') {
      const page = await new Anthropic({ apiKey: key, timeout: 8000, maxRetries: 0 }).models.list({ limit: 100 })
      // (Every question asks for a little effort and an answer in a set form: a model that takes neither can't be the robot's brain.)
      models = page.data.filter((m) => m.lifecycle !== 'retired' && m.capabilities?.structured_outputs?.supported !== false && m.capabilities?.effort?.low?.supported !== false).map((m) => ({ id: m.id, label: m.display_name || m.id }))
    } else if (provider === 'local') {
      if (!/^https?:\/\//i.test(own) || !URL.canParse(own)) throw new Error('That isn\'t a web address.')
      // Ollama says which of its models can chat; the others only have a list of names.
      const ollama = await ollamaModels(own, key)
      models = (ollama ? ollama.filter((m) => !m.capabilities || m.capabilities.includes('completion')).map((m) => ({ id: m.name, label: ollamaLabel(m) })) : (await openaiList(chatRoot(own), key)).filter((m) => !/embed/i.test(m.id)).map((m) => ({ id: m.id, label: m.id })))
        .sort((a, b) => a.label.localeCompare(b.label))
    } else {
      const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '')
      models = (await openaiList(base, key)).filter((m) => chats(m.id)).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)).map((m) => ({ id: m.id, label: m.id }))
    }
    if (!models.length) throw new Error(own ? 'It has no models yet: download one there first.' : 'It listed no models.')
    const list: ModelList = { models, live: true, problem: '' }
    cache.set(id, { at: Date.now(), list })
    return list
  } catch (error) {
    const status = (error as { status?: number }).status
    const why = status === 401 ? 'The API key was refused.' : error instanceof TypeError || (error as Error).name === 'TimeoutError' ? 'It didn\'t answer.' : (error as Error).message
    return { models: fixed, live: false, problem: why.slice(0, 200) }
  }
}

/** The usual places of an AI server of your own: Ollama and LM Studio, on this server and on the computer the portal is open on. */
export async function findAiServers(from: string | undefined): Promise<{ url: string; name: string; models: number }[]> {
  const ip = (from ?? '').replace(/^::ffff:/, '')
  // Only a computer at home is looked at.
  const near = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)\d+\.\d+$|^(10\.\d+|192\.168)\.\d+\.\d+$/.test(ip) ? [ip] : []
  const looks = ['127.0.0.1', ...near].flatMap((host) => [{ host, port: 11434, name: 'Ollama' }, { host, port: 1234, name: 'LM Studio' }])
  const found = await Promise.all(looks.map(async ({ host, port, name }) => {
    const url = `http://${host}:${port}`
    const response = await fetch(`${url}/v1/models`, { signal: AbortSignal.timeout(2500) }).catch(() => null)
    const data = response?.ok ? ((await response.json().catch(() => null)) as { data?: unknown[] } | null) : null
    return Array.isArray(data?.data) ? { url, name, models: data.data.length } : null
  }))
  return found.filter((f) => f !== null)
}
