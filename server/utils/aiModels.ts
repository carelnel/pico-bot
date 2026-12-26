// Which AI models can be picked: asked from Claude, OpenAI or your own server, so a model that came
// out after this version of the portal is there too.
import Anthropic from '@anthropic-ai/sdk'
import type { ModelList } from '../../shared/models'
import { anthropicModels, openaiModels } from './ai'
import { getSettings } from './settings'

const KEEP_MS = 10 * 60_000
const cache = new Map<string, { at: number; list: ModelList }>()

/** OpenAI lists everything it has: pictures, speech and search tools as well as the models that chat. */
export function chats(id: string): boolean {
  return /^(gpt-|chatgpt-|o\d)/.test(id) && !/(audio|realtime|image|transcribe|tts|instruct|embedding|moderation|search|codex|deep-research|vision|live|video)/.test(id)
}

async function openaiList(base: string, key: string): Promise<{ id: string; created?: number }[]> {
  const response = await fetch(`${base}/models`, { headers: key && key !== 'none' ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error(response.status === 401 ? 'The API key was refused.' : `It answered ${response.status}.`)
  const data = (await response.json()) as { data?: { id?: unknown; created?: number }[] }
  if (!Array.isArray(data.data)) throw new Error('It sent something that isn\'t a list of models.')
  return data.data.filter((m): m is { id: string; created?: number } => typeof m.id === 'string' && m.id.length <= 200)
}

/** Every chat model of one provider. `own`: the address of a server of your own, instead of OpenAI's. */
export async function aiModels(provider: 'anthropic' | 'openai', own = ''): Promise<ModelList> {
  const settings = getSettings()
  own = own.trim().replace(/\/+$/, '')
  const fixed = own ? [] : provider === 'anthropic' ? anthropicModels : openaiModels
  // (The saved key is for OpenAI, or for the server it was saved with; an address that was only typed gets none.)
  const saved = settings.chat.openaiBaseUrl.trim().replace(/\/+$/, '')
  const key = !own
    ? provider === 'anthropic' ? settings.ai.anthropicKey || process.env.ANTHROPIC_API_KEY || '' : settings.ai.openaiKey || process.env.OPENAI_API_KEY || ''
    : own === saved && settings.ai.openaiKey ? settings.ai.openaiKey : 'none'
  if (!own && !key) return { models: fixed, live: false, problem: 'Save an API key first and every model of your account is listed here.' }
  const id = `${provider}|${own}|${key.slice(-8)}`
  const known = cache.get(id)
  if (known && Date.now() - known.at < KEEP_MS) return known.list
  try {
    let models: ModelList['models']
    if (provider === 'anthropic') {
      const page = await new Anthropic({ apiKey: key, timeout: 8000, maxRetries: 0 }).models.list({ limit: 100 })
      // (Every question asks for a little effort and an answer in a set form: a model that takes neither can't be the robot's brain.)
      models = page.data.filter((m) => m.lifecycle !== 'retired' && m.capabilities?.structured_outputs?.supported !== false && m.capabilities?.effort?.low?.supported !== false).map((m) => ({ id: m.id, label: m.display_name || m.id }))
    } else if (own) {
      if (!/^https?:\/\//i.test(own) || !URL.canParse(own)) throw new Error('That isn\'t a web address.')
      models = (await openaiList(/\/v\d+$/.test(own) ? own : `${own}/v1`, key)).map((m) => ({ id: m.id, label: m.id })).sort((a, b) => a.label.localeCompare(b.label))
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
