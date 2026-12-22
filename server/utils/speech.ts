// The speech service (speech/ in this repository): Whisper turns the robot's recording into words,
// Piper turns the reply into a voice. It runs next to this server; SPEECH_URL says where.
import type { AlarmTune } from '../../shared/settings'
import { randomUUID } from 'node:crypto'
import type { VoiceEffects } from '../../shared/effects'
import { effectsOff } from '../../shared/effects'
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

export async function synthesize(text: string, options: { voice?: string; speaker?: number; speed?: number; sampleRate?: number; effects?: VoiceEffects | null } = {}): Promise<Buffer> {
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
      effects: effectsOff(options.effects === undefined ? voice.effects : options.effects) ? null : (options.effects ?? voice.effects),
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

/** The little sound before the robot speaks unasked: two rising notes ("ding") or one low one ("soft"). */
export function chimePcm(kind: 'ding' | 'soft', sampleRate: number): Buffer {
  const notes = kind === 'ding' ? [{ hz: 880, ms: 110, gain: 0.32 }, { hz: 1318.5, ms: 220, gain: 0.3 }] : [{ hz: 587.3, ms: 260, gain: 0.14 }]
  const gap = Math.round(sampleRate * 0.18)
  const total = notes.reduce((n, note) => n + Math.round((sampleRate * note.ms) / 1000), 0) + gap
  const out = Buffer.alloc(total * 2)
  let at = 0
  for (const note of notes) {
    const n = Math.round((sampleRate * note.ms) / 1000)
    for (let i = 0; i < n; i++) {
      // A quick attack and a bell-like fade.
      const envelope = Math.min(1, i / (sampleRate * 0.004)) * Math.exp((-3.5 * i) / n)
      const v = Math.sin((2 * Math.PI * note.hz * i) / sampleRate) + 0.25 * Math.sin((4 * Math.PI * note.hz * i) / sampleRate)
      out.writeInt16LE(Math.round(v * envelope * note.gain * 26000), (at + i) * 2)
    }
    at += n
  }
  return out
}

/** The tune in front of an alarm or a timer: a handful of notes, made here (no sound files). */
export function alarmTunePcm(kind: AlarmTune, sampleRate: number): Buffer {
  // [hertz, milliseconds, loudness, silence after]
  const tunes: Record<Exclude<AlarmTune, 'none'>, [number, number, number, number][]> = {
    beeps: [0, 1, 2].flatMap(() => [[1975, 90, 0.34, 70], [1975, 90, 0.34, 70], [1975, 90, 0.34, 70], [1975, 90, 0.34, 420]] as [number, number, number, number][]),
    rise: [[523.3, 260, 0.2, 30], [659.3, 260, 0.23, 30], [784, 260, 0.26, 30], [1046.5, 520, 0.3, 200], [784, 220, 0.24, 30], [1046.5, 620, 0.3, 250]],
    bells: [[1318.5, 700, 0.3, 120], [1046.5, 700, 0.3, 120], [1568, 1100, 0.3, 250]],
    cuckoo: [0, 1, 2].flatMap(() => [[932.3, 230, 0.32, 60], [740, 330, 0.32, 520]] as [number, number, number, number][]),
    fanfare: [[523.3, 130, 0.28, 20], [523.3, 130, 0.28, 20], [523.3, 130, 0.28, 20], [659.3, 380, 0.3, 40], [587.3, 130, 0.28, 20], [659.3, 130, 0.28, 20], [784, 760, 0.32, 250]],
  }
  if (kind === 'none') return Buffer.alloc(0)
  const notes = tunes[kind]
  const samples = (ms: number) => Math.round((sampleRate * ms) / 1000)
  const out = Buffer.alloc(notes.reduce((n, [, ms, , gap]) => n + samples(ms) + samples(gap), 0) * 2)
  let at = 0
  const bell = kind === 'bells' || kind === 'rise'
  for (const [hz, ms, gain, gap] of notes) {
    const n = samples(ms)
    for (let i = 0; i < n; i++) {
      // Bells ring out; beeps are square-shouldered so they cut through.
      const envelope = bell ? Math.min(1, i / (sampleRate * 0.004)) * Math.exp((-3 * i) / n) : Math.min(1, i / (sampleRate * 0.003), (n - i) / (sampleRate * 0.006))
      const v = Math.sin((2 * Math.PI * hz * i) / sampleRate) + (bell ? 0.3 : 0.12) * Math.sin((4 * Math.PI * hz * i) / sampleRate)
      out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * envelope * gain)) * 26000), (at + i) * 2)
    }
    at += n + samples(gap)
  }
  return out
}

/** Samples made quieter (or louder, without clipping). */
export function scalePcm(pcm: Buffer, gain: number): Buffer {
  if (gain === 1) return pcm
  const out = Buffer.alloc(pcm.length)
  for (let i = 0; i + 1 < pcm.length; i += 2) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm.readInt16LE(i) * gain))), i)
  return out
}

export interface RobotSpeechOptions {
  voice?: string
  speaker?: number
  speed?: number
  effects?: VoiceEffects | null
}

/**
 * The speech a robot will play, synthesised at the rate its speaker runs at. `gain` makes it softer
 * (soft mode) and `chime` puts a little sound in front (something it says unasked).
 */
export async function speechForRobot(text: string, voiceOverride?: RobotSpeechOptions, sampleRate = 16000, extras: { gain?: number; chime?: 'ding' | 'soft' | 'off'; tune?: AlarmTune } = {}) {
  const wav = await synthesize(text, { ...voiceOverride, sampleRate })
  const { pcm: voice, sampleRate: rate } = wavToPcm(wav)
  const gain = extras.gain ?? 1
  let pcm = scalePcm(voice, gain)
  if (extras.tune && extras.tune !== 'none') pcm = Buffer.concat([scalePcm(alarmTunePcm(extras.tune, rate), gain), pcm])
  else if (extras.chime && extras.chime !== 'off') pcm = Buffer.concat([scalePcm(chimePcm(extras.chime, rate), gain), pcm])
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
