// The wake word connection. With the wake word on, each robot keeps one TCP connection open to this
// server (port 8097) and streams its microphone through it, about 32 KB a second. This server checks
// who it is, passes the sound to the speech service (which listens for the wake word and records the
// command after it), and sends the robot what to do: look up, think, speak.
//
// Plain TCP rather than HTTP or websockets, because it is the easiest thing for MicroPython to keep
// open and write to, and the robot needs no extra libraries for it.
import { createHash, timingSafeEqual } from 'node:crypto'
import { eyesFor } from '../../shared/look'
import { createServer } from 'node:net'
import type { Server, Socket } from 'node:net'
import { WAKE_PORT } from '../../shared/wake'
import { useDb } from './db'
import { replyToRobot } from './respond'
import { logEvent, markActive, touchRobot } from './robots'
import { settingsFor } from './settings'
import { speechUrl } from './speech'
import { noteWake, wakeHeard, wakePeak } from './wakeLog'

export const wakePort = () => Number(process.env.WAKE_PORT) || WAKE_PORT

interface SessionInfo {
  robotId: string
  since: string
  lastWake: string | null
  lastHeard: string | null
  upstream: 'connecting' | 'ready' | 'closed' | 'error'
  error: string | null
}

/** Where a session's news for the robot goes: a line of JSON at a time. A TCP socket, or a list a web page collects. */
interface WakeLine {
  readonly destroyed: boolean
  write(line: string): unknown
  end(): unknown
}

const sessions = new Map<string, WakeSession>()
let server: Server | undefined

function wakeKey(robotId: string): string {
  const { wake, voice } = settingsFor(robotId)
  return JSON.stringify({ wake, stt: voice.sttModel, lang: voice.language, pause: voice.pauseSeconds, most: voice.listenSeconds })
}

function checkRobot(id: string, secret: string): boolean {
  const row = useDb().prepare('SELECT secret_hash, status FROM robots WHERE id = ?').get(id) as { secret_hash: string; status: string } | undefined
  if (!row || row.status !== 'paired' || !secret) return false
  const hash = createHash('sha256').update(secret).digest('hex')
  return row.secret_hash.length === hash.length && timingSafeEqual(Buffer.from(row.secret_hash), Buffer.from(hash))
}

function isPaired(id: string): boolean {
  const row = useDb().prepare('SELECT status FROM robots WHERE id = ?').get(id) as { status: string } | undefined
  return row?.status === 'paired'
}

class WakeSession {
  info: SessionInfo
  private upstream: WebSocket | null = null
  private key = ''
  private state: 'listening' | 'busy' = 'listening'
  private followUp = false
  /** The wake-up (wakeLog.ts) that what is said now belongs to. */
  private woke: number | null = null
  /** It listens because its talk button was pressed. */
  private pressed = false
  private buffer: Buffer = Buffer.alloc(0)
  private timer: ReturnType<typeof setInterval>

  constructor(
    readonly robotId: string,
    private socket: WakeLine,
  ) {
    this.info = { robotId, since: new Date().toISOString(), lastWake: null, lastHeard: null, upstream: 'connecting', error: null }
    this.connectUpstream()
    // Settings changed in the portal (another word, the engine, sensitivity): start listening afresh.
    this.timer = setInterval(() => {
      // A robot removed in the portal (lost, or given away) stops being listened to at once, not
      // whenever its connection happens to end.
      if (!settingsFor(this.robotId).wake.enabled || !isPaired(this.robotId)) return this.close()
      if (wakeKey(this.robotId) !== this.key) this.connectUpstream()
    }, 3000)
  }

  private send(event: Record<string, unknown>) {
    if (!this.socket.destroyed) this.socket.write(`${JSON.stringify(event)}\n`)
  }

  private connectUpstream() {
    this.upstream?.close()
    this.key = wakeKey(this.robotId)
    const { wake, voice } = settingsFor(this.robotId)
    const params = new URLSearchParams({
      engine: wake.engine,
      model: wake.model,
      phrase: wake.engine === 'whisper' ? wake.phrase : '',
      sensitivity: String(wake.sensitivity),
      stt_model: voice.sttModel,
      language: voice.language,
      max_seconds: String(voice.listenSeconds),
      quiet: String(voice.pauseSeconds),
    })
    const ws = new WebSocket(`${speechUrl().replace(/^http/, 'ws')}/wake?${params}`)
    ws.binaryType = 'arraybuffer'
    this.upstream = ws
    this.info.upstream = 'connecting'
    ws.addEventListener('message', (m) => {
      if (ws !== this.upstream || typeof m.data !== 'string') return
      let message: Record<string, unknown>
      try {
        message = JSON.parse(m.data) as Record<string, unknown>
      } catch {
        return
      }
      void this.onUpstream(message).catch((error) => console.error('[wake]', error))
    })
    ws.addEventListener('close', () => {
      if (ws !== this.upstream) return
      this.info.upstream = this.info.upstream === 'error' ? 'error' : 'closed'
      // The speech service restarted or refused: the robot reconnects in a little while.
      setTimeout(() => ws === this.upstream && this.close(), 1000)
    })
    ws.addEventListener('error', () => {
      if (ws !== this.upstream) return
      this.info.upstream = 'error'
      this.info.error ??= 'The speech service isn\'t answering.'
    })
  }

  private toUpstream(message: string | Buffer) {
    if (this.upstream?.readyState === WebSocket.OPEN) this.upstream.send(message)
  }

  private async onUpstream(m: Record<string, unknown>) {
    switch (m.event) {
      case 'ready':
        this.info.upstream = 'ready'
        this.info.error = null
        break
      case 'error':
        this.info.upstream = 'error'
        this.info.error = String(m.message ?? 'Wake word listening failed.')
        console.error('[wake]', this.info.error)
        break
      case 'wake':
        this.info.lastWake = new Date().toISOString()
        markActive(this.robotId)
        touchRobot(this.robotId, { mode: 'listening' }, undefined, true)
        logEvent(this.robotId, 'wake', m.heard ? String(m.heard) : `score ${m.score}`)
        {
          const { wake } = settingsFor(this.robotId)
          this.woke = noteWake({ robotId: this.robotId, engine: wake.engine, word: wake.engine === 'whisper' ? wake.phrase : wake.model, score: typeof m.score === 'number' ? m.score : null, heardWord: m.heard ? String(m.heard) : null })
        }
        this.send({ event: 'wake' })
        break
      case 'peak':
        if (this.woke !== null && typeof m.score === 'number') wakePeak(this.woke, m.score)
        break
      case 'nothing':
        if (this.woke !== null) wakeHeard(this.woke, '')
        this.woke = null
        this.pressed = false
        this.send({ event: 'idle' })
        this.toUpstream(JSON.stringify({ type: 'reset' }))
        break
      case 'command': {
        const heard = String(m.text ?? '').trim()
        this.info.lastHeard = heard
        this.state = 'busy'
        const word = this.woke !== null
        const pressed = this.pressed
        this.pressed = false
        if (this.woke !== null) wakeHeard(this.woke, heard)
        this.woke = null
        this.send({ event: 'thinking', heard })
        const { voice } = settingsFor(this.robotId)
        try {
          // This connection listens on by itself after a reply (the follow-up setting), so no extra "listen" is queued.
          const reply = await replyToRobot(this.robotId, heard, undefined, undefined, { noListen: true, hearing: { how: word ? 'word' : pressed ? 'button' : 'followup', whisper: voice.sttModel, pauseMs: voice.pauseSeconds * 1000, hearMs: typeof m.seconds === 'number' ? m.seconds * 1000 : undefined } })
          const { wake } = settingsFor(this.robotId)
          this.followUp = wake.followUp && !!heard && reply.after !== 'sleep' && !['stop', 'sleep', 'switch', 'false_wake'].includes(reply.command ?? '')
          this.send({ event: 'reply', say: reply.say, expression: reply.expression, chest: reply.chest, gesture: reply.gesture, eyes: eyesFor(reply.say), audio: reply.audio, after: reply.after ?? null })
        } catch (error) {
          console.error('[wake] reply failed', error)
          this.send({ event: 'idle' })
          this.ready()
        }
        break
      }
    }
  }

  /** The robot finished speaking: listen for a follow-up, or for the wake word again. */
  private ready() {
    this.state = 'listening'
    if (this.followUp) {
      this.followUp = false
      this.toUpstream(JSON.stringify({ type: 'listen', timeout: 5 }))
    } else {
      this.toUpstream(JSON.stringify({ type: 'reset' }))
    }
  }

  /** Frames from the robot: "A" + length + sound, or "J" + length + JSON. */
  onData(chunk: Buffer) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk
    while (this.buffer.length >= 3) {
      const kind = this.buffer[0]
      const length = this.buffer.readUInt16LE(1)
      if (this.buffer.length < 3 + length) break
      const body = this.buffer.subarray(3, 3 + length)
      this.buffer = this.buffer.subarray(3 + length)
      if (kind === 0x41) {
        if (this.state === 'listening') this.toUpstream(Buffer.from(body))
      } else if (kind === 0x4a) {
        let control: { type?: string }
        try {
          control = JSON.parse(body.toString('utf8')) as { type?: string }
        } catch {
          continue
        }
        if (control.type === 'ready') this.ready()
        if (control.type === 'listen') {
          // The talk button: record a command without the wake word.
          this.state = 'listening'
          this.woke = null
          this.pressed = true
          this.toUpstream(JSON.stringify({ type: 'listen', timeout: 5 }))
          this.send({ event: 'wake' })
        }
      } else {
        // Out of step: drop what we have, the next frame starts clean.
        this.buffer = Buffer.alloc(0)
      }
    }
  }

  close() {
    clearInterval(this.timer)
    this.upstream?.close()
    this.upstream = null
    if (!this.socket.destroyed) this.socket.end()
    if (sessions.get(this.robotId) === this) sessions.delete(this.robotId)
  }
}

/** A robot's wake word connection: straight on port 8097, or handed over by the robots' door. */
export function acceptWake(socket: Socket, first?: Buffer) {
  socket.setNoDelay(true)
  socket.setTimeout(30_000)
  let hello: Buffer = Buffer.alloc(0)
  let session: WakeSession | undefined
  const fail = (message: string) => {
    socket.end(`${JSON.stringify({ event: 'hello', ok: false, message })}\n`)
  }
  socket.on('timeout', () => socket.destroy())
  socket.on('error', () => session?.close())
  socket.on('close', () => session?.close())
  const onData = (chunk: Buffer) => {
    if (session) return session.onData(chunk)
    hello = Buffer.concat([hello, chunk])
    const nl = hello.indexOf(0x0a)
    if (nl > 1024) return void socket.destroy()
    if (nl < 0) {
      if (hello.length > 1024) socket.destroy()
      return
    }
    let who: { id?: unknown; secret?: unknown } | null
    try {
      who = JSON.parse(hello.subarray(0, nl).toString('utf8'))
    } catch {
      return fail('Say hello with a line of JSON first.')
    }
    // Anything can connect to this port: only a line that really is an id and a secret gets further.
    if (!who || typeof who !== 'object' || typeof who.id !== 'string' || typeof who.secret !== 'string') return fail('Say hello with a line of JSON first.')
    if (!who.id || !checkRobot(who.id, who.secret)) return fail('Unknown robot or wrong secret.')
    const { wake } = settingsFor(who.id)
    if (!wake.enabled) return fail('The wake word is switched off for this robot in the portal.')
    sessions.get(who.id)?.close()
    session = new WakeSession(who.id, socket)
    sessions.set(who.id, session)
    socket.write(`${JSON.stringify({ event: 'hello', ok: true, chime: wake.chime })}\n`)
    const rest = hello.subarray(nl + 1)
    if (rest.length) session.onData(rest)
  }
  socket.on('data', onData)
  if (first?.length) onData(first)
}

// --- The virtual robot's way in -----------------------------------------------------------------
// A web page can't open a plain TCP connection, so the virtual robot hands its microphone over in
// small pieces instead (a few requests a second), and gets the session's news back with each one.
// Behind that it is the same session as a real robot's: the same listening, the same replies.

class Collected implements WakeLine {
  destroyed = false
  lines: string[] = []
  fedAt = Date.now()
  write(line: string) {
    if (this.lines.length < 200) this.lines.push(line)
  }
  end() {
    this.destroyed = true
  }
}
const collected = new Map<string, { line: Collected; session: WakeSession }>()
let sweeper: ReturnType<typeof setInterval> | undefined

/** The next piece of a virtual robot's microphone (the same frames as on port 8097). Answers with what the session has to say. */
export function feedWake(robotId: string, frames: Buffer): { ok: boolean; off?: boolean; message?: string; chime?: boolean; events: unknown[] } {
  const { wake } = settingsFor(robotId)
  let mine = collected.get(robotId)
  if (!wake.enabled) {
    mine?.session.close()
    collected.delete(robotId)
    return { ok: false, off: true, message: 'The wake word is switched off for this robot in the portal.', events: [] }
  }
  if (!mine || mine.line.destroyed || sessions.get(robotId) !== mine.session) {
    sessions.get(robotId)?.close()
    const line = new Collected()
    mine = { line, session: new WakeSession(robotId, line) }
    sessions.set(robotId, mine.session)
    collected.set(robotId, mine)
  }
  mine.line.fedAt = Date.now()
  if (frames.length) mine.session.onData(frames)
  // A page that was closed stops feeding: its session is ended a little later.
  sweeper ??= setInterval(() => {
    for (const [id, c] of collected) {
      if (Date.now() - c.line.fedAt < 15_000 && !c.line.destroyed) continue
      c.session.close()
      collected.delete(id)
    }
    if (!collected.size) {
      clearInterval(sweeper)
      sweeper = undefined
    }
  }, 2000)
  sweeper.unref?.()
  const events = mine.line.lines.splice(0).flatMap((l) => {
    try {
      return [JSON.parse(l) as unknown]
    } catch {
      return []
    }
  })
  return { ok: true, chime: wake.chime, events }
}

export function startWakeServer() {
  if (server) return
  server = createServer((socket) => acceptWake(socket))
  server.on('error', (error) => console.error(`[wake] Can't listen on port ${wakePort()}:`, error.message))
  server.listen(wakePort(), '0.0.0.0')
}

export function wakeSessions(): SessionInfo[] {
  return [...sessions.values()].map((s) => s.info)
}
