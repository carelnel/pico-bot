// The voice library: the speech service looks through Hugging Face (speech/library.py); these are
// the portal's hands on it. Everything a stranger wrote arrives here as plain text and stays that.
import { speechUrl } from './speech'

export const VOICE_KEY = /^[A-Za-z0-9][\w+.-]{0,79}$/
export const HF_REPO = /^[A-Za-z0-9][\w.-]{0,95}\/\w[\w.-]{0,95}$/
export const HF_PATH = /^\w[\w+\-.=() ]*(\/\w[\w+\-.=() ]*){0,7}$/
export const HF_REVISION = /^[0-9a-f]{40}$/

/** Asks the speech service's library and hands back its answer; its own sentence when it says no. */
export async function libraryFetch(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${speechUrl()}/library${path}`, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 60_000) })
  } catch {
    throw createError({ statusCode: 503, statusMessage: 'The speech service isn\'t answering. On the server, check it with: systemctl status pico-bot-speech' })
  }
  if (response.status === 404 && !(response.headers.get('content-type') ?? '').includes('json')) {
    throw createError({ statusCode: 503, statusMessage: 'The speech service is older than the portal. Run "update" on the server to bring both up to date.' })
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { detail?: unknown }
    // An older speech service has no library and says so with a bare "Not Found".
    if (response.status === 404 && body.detail === 'Not Found') throw createError({ statusCode: 503, statusMessage: 'The speech service is older than the portal. Run "update" on the server to bring both up to date.' })
    const detail = typeof body.detail === 'string' ? body.detail.replace(/[^\x20-\x7e]/g, ' ').slice(0, 300) : 'The voice library couldn\'t do that.'
    throw createError({ statusCode: [400, 404, 503].includes(response.status) ? response.status : 502, statusMessage: detail })
  }
  return response
}

export async function libraryJson<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  return (await (await libraryFetch(path, init)).json()) as T
}

/** A sound sample for the browser: sound and nothing else, whatever the far end called it. */
export async function librarySound(event: Parameters<typeof setHeader>[0], path: string): Promise<Buffer> {
  const response = await libraryFetch(path)
  const kind = (response.headers.get('content-type') ?? '').split(';')[0]!.trim()
  if (!/^audio\/(mpeg|wav|ogg|flac|mp4)$/.test(kind)) throw createError({ statusCode: 502, statusMessage: 'That sample isn\'t a sound file.' })
  setHeader(event, 'content-type', kind)
  setHeader(event, 'content-disposition', 'inline')
  setHeader(event, 'content-security-policy', 'default-src \'none\'; sandbox')
  setHeader(event, 'cache-control', 'private, max-age=86400')
  return Buffer.from(await response.arrayBuffer())
}

export function wanted(value: unknown, pattern: RegExp, what: string): string {
  const text = typeof value === 'string' ? value : ''
  if (!pattern.test(text) || text.includes('..')) throw createError({ statusCode: 400, statusMessage: `That isn't ${what}.` })
  return text
}
