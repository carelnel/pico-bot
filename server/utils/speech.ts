// The speech service (speech/ in this repository): Whisper turns the robot's recording into words,
// Piper turns the reply into a voice. It runs next to this server; SPEECH_URL says where.
import type { AlarmTune } from '../../shared/settings'
import { randomUUID } from 'node:crypto'
import type { VoiceEffects } from '../../shared/effects'
import type { SpokenWord } from '../../shared/pronounce'
import { effectsOff } from '../../shared/effects'
import { voiceFor } from './character'
import { listRobots } from './robots'
import { getSettings, settingsFor } from './settings'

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

// Whisper and the voice are loaded into memory the first time they are used, which makes the first
// question after a restart a few seconds slower than every one after it. So they are asked for
// ahead of time: at start, and again when another model or voice is chosen.
let warmed = ''
export async function warmSpeech(): Promise<boolean> {
  const { sttModel } = getSettings().voice
  const paired = listRobots('paired')
  const voices = [...new Set((await Promise.all((paired.length ? paired.map((r) => r.id) : [null]).map((id) => voiceFor(id)))).map((v) => v.voice))].slice(0, 3)
  const want = [sttModel, ...voices].join('|')
  if (want === warmed) return true
  try {
    const health = (await (await fetch(`${speechUrl()}/health`, { signal: AbortSignal.timeout(3000) })).json()) as { voicesInstalled?: string[] }
    await fetch(`${speechUrl()}/stt/preload?model=${encodeURIComponent(sttModel)}`, { method: 'POST', signal: AbortSignal.timeout(600_000) })
    // Only voices that are already on the disk: nothing is downloaded behind anyone's back.
    for (const voice of voices.filter((v) => health.voicesInstalled?.includes(v))) {
      await fetch(`${speechUrl()}/tts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Hello.', voice, sample_rate: 16000 }), signal: AbortSignal.timeout(120_000) })
    }
    warmed = want
    return true
  } catch {
    return false // no speech service (yet): tried again in a while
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

export async function transcribe(wav: Buffer, overrides: { model?: string; language?: string; hotwords?: string; robotId?: string } = {}): Promise<{ text: string; language?: string }> {
  const { voice } = settingsFor(overrides.robotId)
  const params = new URLSearchParams({ model: overrides.model ?? voice.sttModel, language: overrides.language ?? voice.language })
  // Names worth listening for, so "Pico" isn't written "Peeko".
  if (overrides.hotwords) params.set('hotwords', overrides.hotwords.slice(0, 300))
  const response = await speechFetch(`/stt?${params}`, { method: 'POST', body: new Uint8Array(wav), headers: { 'content-type': 'audio/wav' } })
  return (await response.json()) as { text: string; language?: string }
}

/** A press of the talk button after which nobody says anything is given up on after this many seconds. */
const START_WITHIN = 8

/**
 * Hears a robot's recording while it is still arriving. The speech service follows along and says
 * when the speaker has stopped; from that moment the answer can be worked on, although the robot
 * may go on recording the room for seconds more. `onEnd` is the moment to tell the robot it can stop.
 *
 * `text` is known as early as that allows; `done` is when the whole recording has arrived.
 * Anything that goes wrong on the way (an older speech service, a dropped connection) falls back
 * to the old way: the whole recording, once it is all here.
 */
export function hearLive(body: AsyncIterable<Buffer> | NodeJS.ReadableStream, opts: { sampleRate: number; hotwords?: string; maxSeconds?: number; robotId?: string; startWithin?: number; onEnd?: () => void }): { text: Promise<string>; done: Promise<number>; spoke: () => boolean | undefined } {
  const { voice } = settingsFor(opts.robotId)
  const most = ((opts.maxSeconds ?? voice.listenSeconds) + 10) * opts.sampleRate * 2
  const chunks: Buffer[] = []
  let bytes = 0
  let ws: WebSocket | null = null
  let open = false
  let ended = false // the speech service has heard enough
  let finished = false // the recording has all arrived
  let settled = false
  let sent = 0
  let spoke: boolean | undefined // whether there was a voice at all; undefined while (or when) nobody can say
  let settle: (text: string) => void = () => {}
  const text = new Promise<string>((resolve) => { settle = resolve })
  const answer = (value: string) => {
    if (settled) return
    settled = true
    settle(value)
    try {
      ws?.close()
    } catch {
      /* already gone */
    }
  }
  const whole = async () => {
    if (settled) return
    const pcm = Buffer.concat(chunks)
    try {
      answer(pcm.length > 3200 ? (await transcribe(pcmToWav(pcm, opts.sampleRate), { hotwords: opts.hotwords, robotId: opts.robotId })).text : '')
    } catch {
      answer('')
    }
  }
  const fallBack = () => {
    ws = null
    if (finished) void whole()
  }
  const flush = () => {
    if (!ws || !open || ended) return
    while (sent < chunks.length) ws.send(new Uint8Array(chunks[sent++]!))
    if (finished) ws.send(JSON.stringify({ type: 'end' }))
  }
  // The speech service listens at 16 kHz, which is what every robot records at.
  if (opts.sampleRate === 16000) {
    try {
      const params = new URLSearchParams({ stt_model: voice.sttModel, language: voice.language, max_seconds: String(opts.maxSeconds ?? voice.listenSeconds + 2), quiet: String(voice.pauseSeconds), start: String(opts.startWithin ?? START_WITHIN), hotwords: (opts.hotwords ?? '').slice(0, 300) })
      const socket = new WebSocket(`${speechUrl().replace(/^http/, 'ws')}/hear?${params}`)
      ws = socket
      socket.addEventListener('open', () => {
        open = true
        flush()
      })
      socket.addEventListener('message', (m) => {
        if (socket !== ws || typeof m.data !== 'string') return
        let message: { event?: string; text?: string; speech?: boolean }
        try {
          message = JSON.parse(m.data) as { event?: string; text?: string; speech?: boolean }
        } catch {
          return
        }
        if (message.event === 'speech') spoke = true
        else if (typeof message.speech === 'boolean') spoke = message.speech
        if (message.event === 'end' && !ended) {
          ended = true
          if (!finished) opts.onEnd?.()
        } else if (message.event === 'text') answer(String(message.text ?? ''))
        else if (message.event === 'error') fallBack()
      })
      socket.addEventListener('close', () => socket === ws && !settled && fallBack())
      socket.addEventListener('error', () => socket === ws && !settled && fallBack())
    } catch {
      ws = null
    }
  }
  const done = (async () => {
    try {
      for await (const chunk of body as AsyncIterable<Buffer>) {
        chunks.push(chunk)
        bytes += chunk.length
        // Nobody says up front how long a recording will be, so it is cut off here once it is
        // longer than any robot is allowed to listen.
        if (bytes > most) {
          (body as { destroy?: () => void }).destroy?.()
          break
        }
        flush()
        // Without the speech service listening along (an older one, or it failed), nobody can say
        // when the speaker has stopped: then a recording is as long as it always was.
        if (!ws && !ended && bytes >= voice.recordSeconds * opts.sampleRate * 2) {
          ended = true
          opts.onEnd?.()
        }
      }
    } catch {
      /* the robot went away mid-recording: what arrived is what there is */
    }
    finished = true
    if (bytes <= 3200) answer('')
    else if (ws) {
      flush()
      // Whisper has a minute for it; after that the old way gets its turn.
      setTimeout(() => void whole(), 60_000).unref()
    } else void whole()
    return bytes
  })()
  return { text, done, spoke: () => spoke }
}

export async function synthesize(text: string, options: { voice?: string; speaker?: number; speed?: number; sampleRate?: number; effects?: VoiceEffects | null; words?: SpokenWord[] } = {}): Promise<Buffer> {
  const { voice } = settingsFor(null)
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
      // Only here, at the last moment: everything else keeps the real spelling.
      words: options.words ?? voice.words,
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

// A reply that is still being made: its sentences are added as their voice is ready, and the robot
// plays what there is while the rest is on its way.
export interface LiveClip {
  id: string
  sampleRate: number
  chunks: Buffer[]
  bytes: number
  done: boolean
  expires: number
  waiting: (() => void)[]
  /** When the robot began to play it (0: it has not asked for it yet). */
  startedAt: number
}
const liveClips = new Map<string, LiveClip>()

export function openLiveClip(sampleRate: number): LiveClip {
  const t = Date.now()
  for (const [key, clip] of liveClips) if (clip.expires < t) liveClips.delete(key)
  const clip: LiveClip = { id: randomUUID(), sampleRate, chunks: [], bytes: 0, done: false, expires: t + 5 * 60_000, waiting: [], startedAt: 0 }
  liveClips.set(clip.id, clip)
  return clip
}

function wake(clip: LiveClip) {
  for (const w of clip.waiting.splice(0)) w()
}
export function addToLiveClip(clip: LiveClip, pcm: Buffer) {
  if (clip.done || !pcm.length) return
  clip.chunks.push(pcm)
  clip.bytes += pcm.length
  wake(clip)
}
export function endLiveClip(clip: LiveClip) {
  clip.done = true
  wake(clip)
}
export const takeLiveClip = (id: string) => liveClips.get(id)

/** The clip's sound, piece by piece, as it becomes ready. Ends when the reply has been said in full. */
export async function* liveClipChunks(clip: LiveClip, stallMs = 25_000): AsyncGenerator<Buffer> {
  let at = 0
  clip.startedAt ||= Date.now()
  for (;;) {
    while (at < clip.chunks.length) yield clip.chunks[at++]!
    if (clip.done) return
    // Wait for the next sentence, but not for ever: a robot left hanging would stay busy.
    const got = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), stallMs)
      clip.waiting.push(() => {
        clearTimeout(timer)
        resolve(true)
      })
    })
    if (!got) return
  }
}

/** The whole of a live clip, once it is finished (for anything that can't play while it downloads). */
export async function wholeLiveClip(clip: LiveClip): Promise<Buffer> {
  const parts: Buffer[] = []
  for await (const chunk of liveClipChunks(clip)) parts.push(chunk)
  return Buffer.concat(parts)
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
  // A command that was never picked up (the robot was off) leaves its entry behind; the sound
  // itself is gone after five minutes, so entries far older than the newest are dropped. Command
  // ids only go up.
  if (commandClips.size > 200) for (const id of commandClips.keys()) if (id < commandId - 2000) commandClips.delete(id)
  commandClips.set(commandId, clip)
}
export function commandAudio(commandId: number) {
  const clip = commandClips.get(commandId)
  commandClips.delete(commandId)
  return clip
}

/**
 * Says a reply a sentence at a time: each sentence is turned into a voice as soon as it is known and
 * added to one live clip, so the robot is already talking while the rest is still being worked out.
 */
export function speakLive(voiceOverride: RobotSpeechOptions | undefined, sampleRate = 16000) {
  const clip = openLiveClip(sampleRate)
  let queue: Promise<void> = Promise.resolve()
  let said = 0
  let failed = 0
  let firstDone: (ok: boolean) => void = () => {}
  /** True once the first sentence can be played; false when there is no voice to be had. */
  const first = new Promise<boolean>((resolve) => { firstDone = resolve })
  // A short breath between sentences that were made apart.
  const gap = Buffer.alloc(Math.round(sampleRate * 0.12) * 2)
  // Where in the sound each sentence begins, so that a reply cut short can say how far it got.
  const marks: { text: string; from: number }[] = []
  const perSecond = sampleRate * 2
  // While it looks something up there is nothing to say for a while: quiet is sent instead, so the
  // robot keeps playing (and blinking) rather than waiting on a sound that has stopped coming.
  let quiet: ReturnType<typeof setInterval> | null = null
  const release = () => {
    if (quiet) clearInterval(quiet)
    quiet = null
  }
  return {
    clip,
    first,
    hold(maxMs = 45_000) {
      if (quiet || clip.done) return
      const until = Date.now() + maxMs
      const piece = Buffer.alloc(Math.round(sampleRate * 0.1) * 2)
      quiet = setInterval(() => {
        if (clip.done || Date.now() > until) release()
        else if (said > 0) addToLiveClip(clip, piece)
      }, 100)
      quiet.unref?.()
    },
    release,
    /**
     * The sentences the robot had begun to say when it was cut short. `playedBytes` is how much
     * sound the robot says came out; without it, the time since it began playing is used.
     * Null when this sound is not what was cut: never asked for, or over well before now.
     */
    heardSoFar(playedBytes?: number): string | null {
      if (!clip.startedAt) return null
      const byClock = ((Date.now() - clip.startedAt) / 1000) * perSecond
      if (clip.done && byClock > clip.bytes + 5 * perSecond) return null
      const played = playedBytes !== undefined && Number.isFinite(playedBytes) && playedBytes >= 0 ? Math.min(playedBytes, byClock) : byClock
      return marks.filter((m, i) => i === 0 || m.from < played).map((m) => m.text).join(' ')
    },
    say(sentence: string) {
      const text = sentence.trim()
      if (!text || clip.done) return
      queue = queue.then(async () => {
        try {
          const { pcm } = wavToPcm(await synthesize(text, { ...voiceOverride, sampleRate }))
          if (said > 0) addToLiveClip(clip, gap)
          marks.push({ text, from: clip.bytes })
          addToLiveClip(clip, pcm)
          said += 1
          firstDone(true)
        } catch {
          failed += 1
          // No voice for the very first sentence means no speech service: don't keep the robot waiting.
          if (!said) firstDone(false)
        }
      })
    },
    /** Someone cut it short: what is playing ends here, and nothing more is made. */
    stop() {
      release()
      endLiveClip(clip)
      firstDone(said > 0)
    },
    /** Nothing more to say. Resolves when the last sentence has its voice. */
    async finish() {
      release()
      await queue
      endLiveClip(clip)
      firstDone(said > 0)
      return { sentences: said, failed, bytes: clip.bytes }
    },
  }
}
