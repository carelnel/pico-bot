// The speech service (speech/ in this repository): Whisper turns the robot's recording into words,
// Piper turns the reply into a voice. It runs next to this server; SPEECH_URL says where.
import { randomUUID } from 'node:crypto'
import { getSettings } from './settings'

export const speechUrl = () => (process.env.SPEECH_URL || 'http://127.0.0.1:8096').replace(/\/$/, '')

async function speechFetch(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${speechUrl()}${path}`, { ...init, signal: AbortSignal.timeout(init?.timeoutMs ?? 120_000) })
  } catch {
    throw createError({ statusCode: 503, statusMessage: 'The speech service isn\'t answering. On the server, check it with: systemctl status pico-bot-speech' })
  }
  if (!response.ok) {
    let detail = ''
    try {
      const body = (await response.json()) as { detail?: unknown }
      detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* not JSON */
    }
    throw createError({ statusCode: 502, statusMessage: `The speech service couldn't do that${detail ? `: ${detail}` : '.'}` })
  }
  return response
}

export async function speechStatus(): Promise<{ ok: boolean; detail?: unknown; error?: string }> {
  try {
    const response = await fetch(`${speechUrl()}/health`, { signal: AbortSignal.timeout(3000) })
    return { ok: response.ok, detail: await response.json() }
  } catch {
    return { ok: false, error: 'not answering' }
  }
}

/** Wraps raw 16-bit mono PCM in a WAV header. */
export function pcmToWav(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

/** The PCM samples inside a WAV file (skips whatever chunks come before "data"). */
export function wavToPcm(wav: Buffer): { pcm: Buffer; sampleRate: number } {
  if (wav.toString('ascii', 0, 4) !== 'RIFF') return { pcm: wav, sampleRate: 16000 }
  const sampleRate = wav.readUInt32LE(24)
  let offset = 12
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4)
    const size = wav.readUInt32LE(offset + 4)
    if (id === 'data') return { pcm: wav.subarray(offset + 8, offset + 8 + size), sampleRate }
    offset += 8 + size + (size % 2)
  }
  return { pcm: Buffer.alloc(0), sampleRate }
}

export async function transcribe(wav: Buffer, overrides: { model?: string; language?: string } = {}): Promise<{ text: string; language?: string }> {
  const { voice } = getSettings()
  const params = new URLSearchParams({ model: overrides.model ?? voice.sttModel, language: overrides.language ?? voice.language })
  const response = await speechFetch(`/stt?${params}`, { method: 'POST', body: new Uint8Array(wav), headers: { 'content-type': 'audio/wav' } })
  return (await response.json()) as { text: string; language?: string }
}

export async function synthesize(text: string, options: { voice?: string; speaker?: number; speed?: number; sampleRate?: number } = {}): Promise<Buffer> {
  const { voice } = getSettings()
  const response = await speechFetch('/tts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      voice: options.voice ?? voice.ttsVoice,
      speaker: options.speaker ?? voice.speaker,
      length_scale: options.speed ?? voice.speed,
      sample_rate: options.sampleRate ?? null,
    }),
  })
  return Buffer.from(await response.arrayBuffer())
}

export async function speechJson<T>(path: string, init?: RequestInit): Promise<T> {
  return (await (await speechFetch(path, { ...init, timeoutMs: 600_000 })).json()) as T
}

// Replies waiting for a robot to fetch them. A robot asks within seconds; anything older is dropped.
const clips = new Map<string, { pcm: Buffer; sampleRate: number; expires: number }>()

export function keepClip(pcm: Buffer, sampleRate: number): string {
  const t = Date.now()
  for (const [key, clip] of clips) if (clip.expires < t) clips.delete(key)
  const id = randomUUID()
  clips.set(id, { pcm, sampleRate, expires: t + 5 * 60_000 })
  return id
}

export function takeClip(id: string) {
  return clips.get(id)
}

/** The speech a robot will play, synthesised at the rate its speaker runs at. */
export async function speechForRobot(text: string, voiceOverride?: { voice?: string; speaker?: number; speed?: number }, sampleRate = 16000) {
  const wav = await synthesize(text, { ...voiceOverride, sampleRate })
  const { pcm, sampleRate: rate } = wavToPcm(wav)
  return { id: keepClip(pcm, rate), bytes: pcm.length, sampleRate: rate }
}

// Voice clips made for queued "say" commands, by command id, handed over with the command.
const commandClips = new Map<number, { id: string; bytes: number; sampleRate: number }>()
export function setCommandAudio(commandId: number, clip: { id: string; bytes: number; sampleRate: number }) {
  commandClips.set(commandId, clip)
}
export function commandAudio(commandId: number) {
  const clip = commandClips.get(commandId)
  commandClips.delete(commandId)
  return clip
}
