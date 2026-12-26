import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { IncomingMessage, Server } from 'node:http'
import { request as plainRequest } from 'node:http'
import { request } from 'node:https'
import { createServer } from 'node:net'
import type { Socket } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { blankView, VirtualRobot } from '../../app/lib/virtual/engine'
import { toneMoments, toneSets } from '../../shared/tones'
import type { Credentials, Playback, VirtualSound, VirtualView } from '../../app/lib/virtual/engine'
// @ts-expect-error -- plain scripts, no types
import { startFakeAi } from '../../scripts/fake-ai.mjs'
// @ts-expect-error -- plain scripts, no types
import { startSpeech } from '../../scripts/robot-check.mjs'
// @ts-expect-error -- plain scripts, no types
import { startFakeNdt } from '../speedtest/fake-ndt.mjs'
import { robot, startServer } from './server'
import type { TestServer } from './server'

// The virtual robot is a robot whose body is a web page. These tests say two things: that it goes
// down the real robot's road (the same routes, the same conversation), and that nothing it does
// leaks into what the portal says about the real robots.

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
async function until<T>(look: () => T | Promise<T>, what: string, seconds = 15): Promise<NonNullable<T>> {
  const end = Date.now() + seconds * 1000
  for (;;) {
    const got = await look()
    if (got) return got as NonNullable<T>
    if (Date.now() > end) throw new Error(`Waited ${seconds} s for ${what}`)
    await sleep(50)
  }
}

// A port that is free now and stays free until it is opened, which is minutes later: not one from
// the range the system hands out for outgoing connections, where any of the tests running next to
// this one can be given it in the meantime.
const freePort = (): Promise<number> => new Promise((done) => {
  const port = 20000 + Math.floor(Math.random() * 10000)
  const probe = createServer()
  probe.once('error', () => done(freePort()))
  probe.listen(port, '127.0.0.1', () => probe.close(() => done(port)))
})
/** Straight from the server's database, for what no page shows. */
function count(sql: string, ...args: string[]): number {
  const db = new DatabaseSync(join(s.dataDir, 'pico-bot.db'), { readOnly: true })
  try {
    return (db.prepare(sql).get(...args) as { n: number }).n
  } finally {
    db.close()
  }
}

let s: TestServer
let securePort = 0
let ai: { port: number; close: () => void }
let speech: { heard: string; port: number; server: Server; close: () => void }
let me: Credentials
let ndt: { locate: string; close: () => Promise<void> | void }

const asRobot = (c: { id: string; secret: string; session?: string }, extra: Record<string, string> = {}) => ({ 'x-robot-id': c.id, authorization: `Bearer ${c.secret}`, ...(c.session ? { 'x-virtual-session': c.session } : {}), ...extra })
const switchOn = async () => (await s.api('/api/virtual', { method: 'POST' })).json as Credentials

beforeAll(async () => {
  ai = await startFakeAi(0, { thinkMs: 20, pieceMs: 1 })
  speech = await startSpeech()
  securePort = await freePort()
  ndt = await startFakeNdt({ down: 80, up: 20, seconds: 2 })
  s = await startServer({ SPEECH_URL: `http://127.0.0.1:${speech.port}`, ANTHROPIC_BASE_URL: `http://127.0.0.1:${ai.port}`, ANTHROPIC_API_KEY: 'test', SECURE_PORT: String(securePort), SECURE_HOST: '127.0.0.1', PICO_BOT_SPEEDTEST_URL: ndt.locate, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' })
  await s.api('/api/settings/ai', { method: 'PUT', body: { provider: 'anthropic', anthropicKey: 'test' } })
  await s.api('/api/settings/weather', { method: 'PUT', body: { enabled: false } })
})
afterAll(async () => {
  await s?.stop()
  ai?.close()
  speech?.close()
  await ndt?.close()
})

describe('the virtual robot on the server', () => {
  it('is not there until it is switched on, and then is a paired robot marked virtual', async () => {
    expect((await s.api('/api/virtual')).json.robot).toBeNull()
    expect((await s.api('/api/robots')).json).toEqual([])
    me = await switchOn()
    expect(me.id).toMatch(/^virtual-[0-9a-f]{6}$/)
    expect(me.secret.length).toBeGreaterThanOrEqual(32)
    const list = (await s.api('/api/robots')).json
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: me.id, virtual: true, status: 'paired', board: 'virtual' })
    // Nothing in the list gives the secret away.
    expect(JSON.stringify(list)).not.toContain(me.secret)
  })

  it('is the same robot the next time, with the page that asked last as its body', async () => {
    const again = await switchOn()
    expect(again.id).toBe(me.id)
    expect(again.secret).toBe(me.secret)
    expect(again.session).not.toBe(me.session)
    const old = await s.api('/api/device/heartbeat', { body: { state: { mode: 'idle' } }, headers: asRobot(me) })
    expect(old.status).toBe(409)
    const now = await s.api('/api/device/heartbeat', { body: { state: { mode: 'idle' } }, headers: asRobot(again) })
    expect(now.status).toBe(200)
    me = again
  })

  it('answers what is typed, through the real conversation', async () => {
    const r = await s.api('/api/device/converse', { raw: new Uint8Array(0), headers: asRobot(me, { 'x-typed': encodeURIComponent('what is the meaning of life?'), 'content-type': 'application/octet-stream' }) })
    expect(r.status).toBe(200)
    expect(r.json.heard).toBe('what is the meaning of life?')
    expect(r.json.say).toContain('forty-two')
    expect(r.json.audio?.id).toBeTruthy()
    expect((await s.api(`/api/robots/${me.id}/conversations`)).text).toContain('what is the meaning of life?')
  })

  it('takes a recording a piece at a time, and says when it has heard the end', async () => {
    speech.heard = 'what is the meaning of life?'
    const piece = (first = false) => s.api('/api/device/hear', { raw: new Uint8Array(16000).fill(1), headers: asRobot(me, { 'content-type': 'application/octet-stream', ...(first ? { 'x-first': '1' } : {}) }) })
    expect((await piece(true)).json).toMatchObject({ end: false })
    await piece()
    await piece()
    const end = await until(async () => ((await piece()).json.end ? true : null), 'the end of the sentence to be heard')
    expect(end).toBe(true)
    const r = await s.api('/api/device/converse', { raw: new Uint8Array(0), headers: asRobot(me, { 'x-heard': 'fed', 'content-type': 'application/octet-stream' }) })
    expect(r.json.heard).toBe('what is the meaning of life?')
    expect(r.json.say).toContain('forty-two')
    // That recording is spent: asking again hears nothing.
    speech.heard = ''
    const again = await s.api('/api/device/converse', { raw: new Uint8Array(0), headers: asRobot(me, { 'x-heard': 'fed', 'content-type': 'application/octet-stream' }) })
    expect(again.json?.heard ?? '').toBe('')
  })

  it('tells a real robot that has tones whether it was a voice it heard, and older ones only that it is over', async () => {
    const real = robot(s, 'pico-tones')
    await real.pair()
    // A recording sent while it is made, until the first sign of an answer.
    const ask = (extra: Record<string, string>) => new Promise<{ told: number; heard: string; say: string }>((done, fail) => {
      let told = 0
      const req = plainRequest(`${s.url}/api/device/converse`, { method: 'POST', headers: { ...real.headers, 'content-type': 'application/octet-stream', 'x-early-stop': '2', 'x-asked': 'tap', ...extra } }, (res) => {
        clearInterval(timer)
        req.end()
        let text = ''
        res.on('data', (d) => (text += d)).on('end', () => done({ told, ...(JSON.parse(text) as { heard: string; say: string }) }))
      })
      const timer = setInterval(() => req.write(Buffer.alloc(9600, 1)), 60)
      req.on('information', () => {
        told += 1
        clearInterval(timer)
        req.end()
      }).on('error', fail)
    })
    speech.heard = 'what is the meaning of life?'
    expect(await ask({ 'x-tones': '1' })).toMatchObject({ told: 1, heard: 'what is the meaning of life?' })
    speech.heard = ''
    expect(await ask({ 'x-tones': '1' })).toMatchObject({ told: 0, heard: '', say: '' })
    // The tone for "nothing" is switched off: in words, then. And firmware from before the tones hears what it always did.
    for (const [headers, told] of [[{ 'x-tones': '0' }, 0], [{}, 1]] as const) {
      const r = await ask(headers as Record<string, string>)
      expect(r).toMatchObject({ told, heard: '' })
      expect(r.say).not.toBe('')
    }
    await s.api('/api/robots/pico-tones', { method: 'DELETE' })
  })

  it('does not let a real robot type, or use the web page\'s wake word route', async () => {
    const real = robot(s, 'pico-real')
    await real.pair()
    speech.heard = ''
    const r = await s.api('/api/device/converse', { raw: new Uint8Array(0), headers: { ...real.headers, 'x-typed': encodeURIComponent('open the pod bay doors'), 'content-type': 'application/octet-stream' } })
    expect(r.json?.heard ?? '').not.toContain('pod bay')
    expect((await s.api('/api/device/wake/feed', { raw: new Uint8Array(4), headers: { ...real.headers, 'content-type': 'application/octet-stream' } })).status).toBe(404)
    expect((await s.api('/api/device/wake/feed', { raw: new Uint8Array(4), headers: { 'content-type': 'application/octet-stream' } })).status).toBe(401)
    expect((await s.api('/api/device/hear', { raw: new Uint8Array(4), headers: { ...real.headers, 'content-type': 'application/octet-stream' } })).status).toBe(404)
  })

  it('is left out of everything that counts or watches the real robots', async () => {
    // It has talked, been patted and is "at the desk"; the real one has only said hello.
    const beat = await s.api('/api/device/heartbeat', { body: { state: { mode: 'idle', present: true, uptime: 50 }, events: [{ type: 'touch' }, { type: 'presence', detail: 'arrive' }] }, headers: asRobot(me) })
    expect(beat.status).toBe(200)
    await robot(s, 'pico-real').beat()

    const stats = (await s.api('/api/stats')).json
    expect(stats).toMatchObject({ conversations: 0, pats: 0, words: 0 })
    expect((await s.api('/api/stats/charts')).text).not.toContain(me.id)
    const presence = (await s.api('/api/presence')).json
    expect(presence.present).toBe(false)
    expect(presence.robots.map((r: { id: string }) => r.id)).toEqual(['pico-real'])
    for (const path of ['/api/updates', '/api/diagnostics', '/api/checkup', '/api/away']) {
      const r = await s.api(path)
      expect(r.status, path).toBe(200)
      expect(r.text, path).not.toContain(me.id)
    }
    // The real robot is still seen by them.
    expect((await s.api('/api/updates')).text).toContain('pico-real')
    expect((await s.api('/api/diagnostics')).text).toContain('pico-real')
  })

  it('goes away like any robot, secret and all, and a new one is a different robot', async () => {
    expect((await s.api(`/api/robots/${me.id}`, { method: 'DELETE' })).status).toBe(200)
    expect((await s.api('/api/virtual')).json.robot).toBeNull()
    expect((await s.api('/api/device/heartbeat', { body: {}, headers: asRobot(me) })).status).toBe(401)
    const next = await switchOn()
    expect(next.id).not.toBe(me.id)
    expect(next.secret).not.toBe(me.secret)
    me = next
  })
})

describe('the secure address (for the microphone)', () => {
  const get = (port: number, path: string, headers: Record<string, string> = {}) => new Promise<{ status: number; text: string }>((done, fail) => {
    const ca = readFileSync(join(s.dataDir, 'door-cert.pem'))
    const req = request({ host: '127.0.0.1', port, path, ca, servername: 'pico-bot', agent: false, headers }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d))
      res.on('end', () => done({ status: res.statusCode ?? 0, text }))
    })
    req.on('error', fail)
    req.end()
  })

  it('is closed until it is switched on, serves the portal when it is, and closes again', async () => {
    const before = (await s.api('/api/virtual')).json.secure
    expect(before).toMatchObject({ allowed: true, wanted: false, open: false })
    expect((await s.api('/api/virtual/secure', { method: 'PUT', body: { on: 'yes' } })).status).toBe(400)

    const on = (await s.api('/api/virtual/secure', { method: 'PUT', body: { on: true } })).json
    expect(on).toMatchObject({ wanted: true, open: true, problem: null, port: securePort })
    expect(on.fingerprint).toMatch(/^[0-9a-f]{64}$/)
    const port = securePort

    const page = await get(port, '/virtual')
    expect(page.status).toBe(200)
    expect(page.text).toContain('<div id="__nuxt">')
    expect((await get(port, '/api/health')).status).toBe(200)
    // What Tailscale Funnel lets in from the internet is turned away here as on the usual port.
    expect((await get(port, '/api/robots', { 'tailscale-funnel-request': '?1' })).status).toBe(403)

    const off = (await s.api('/api/virtual/secure', { method: 'PUT', body: { on: false } })).json
    expect(off).toMatchObject({ wanted: false, open: false })
    await expect(get(port, '/api/health')).rejects.toThrow()
  })

  it('cannot be switched on when the server\'s owner has said no', async () => {
    const locked = await startServer({ PICO_BOT_SECURE_PORTAL: 'off', SECURE_PORT: String(await freePort()), SECURE_HOST: '127.0.0.1' })
    try {
      expect((await locked.api('/api/virtual')).json.secure).toMatchObject({ allowed: false, open: false })
      const r = await locked.api('/api/virtual/secure', { method: 'PUT', body: { on: true } })
      expect(r.status).toBe(403)
      expect((await locked.api('/api/virtual')).json.secure.open).toBe(false)
    } finally {
      await locked.stop()
    }
  })
})

/**
 * The speech service's wake word listener, played by a few lines: a websocket that says "wake"
 * after a second of sound and then "command" with `says` after another. One time per `arm()`.
 */
function wakeStandIn(server: Server) {
  const it = { armed: false, says: '', bytes: 0, sockets: 0, controls: [] as string[], arm(says: string) { it.says = says; it.bytes = 0; it.armed = true } }
  server.on('upgrade', (req: IncomingMessage, socket: Socket) => {
    if (!req.url?.startsWith('/wake')) return // (the speech stand-in's own sockets)
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    it.sockets += 1
    const tell = (message: Record<string, unknown>) => {
      const text = Buffer.from(JSON.stringify(message))
      socket.write(Buffer.concat([Buffer.from(text.length < 126 ? [0x81, text.length] : [0x81, 126, text.length >> 8, text.length & 0xff]), text]))
    }
    tell({ event: 'ready' })
    let woke = false
    let buffer = Buffer.alloc(0)
    socket.on('error', () => {})
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      for (;;) {
        if (buffer.length < 2) return
        let length = buffer[1]! & 0x7f
        let at = 2
        if (length === 126) {
          if (buffer.length < 4) return
          length = buffer.readUInt16BE(2)
          at = 4
        } else if (length === 127) {
          if (buffer.length < 10) return
          length = Number(buffer.readBigUInt64BE(2))
          at = 10
        }
        if (buffer.length < at + 4 + length) return
        const mask = buffer.subarray(at, at + 4)
        const body = Buffer.from(buffer.subarray(at + 4, at + 4 + length)).map((b, i) => b ^ mask[i % 4]!)
        const opcode = buffer[0]! & 0x0f
        buffer = buffer.subarray(at + 4 + length)
        if (opcode === 8) return socket.end()
        if (opcode === 1) {
          it.controls.push(body.toString())
          continue
        }
        if (opcode !== 2 || !it.armed) continue
        it.bytes += body.length
        if (!woke && it.bytes >= 32_000) {
          woke = true
          tell({ event: 'wake', score: 0.93 })
        } else if (woke && it.bytes >= 64_000) {
          woke = false
          it.armed = false
          tell({ event: 'command', text: it.says })
        }
      }
    })
  })
  return it
}

/** A microphone that hums and a speaker that swallows: enough for the engine to listen and speak. `ms`: how long it speaks for, at least. */
function standInSound(ms = 0) {
  const heard = { played: 0, beeps: 0, listening: 0, recorded: 0, tones: [] as string[] }
  const sound: VirtualSound = {
    play(body): Playback {
      let stopped = false
      let bytes = 0
      const reader = body.getReader()
      const done = (async () => {
        for (;;) {
          const part = await reader.read()
          if (part.done || stopped) break
          bytes += part.value.length
        }
        for (let t = 0; t < ms && !stopped; t += 20) await sleep(20)
        heard.played += bytes
        return stopped
      })()
      return { done, stop: () => ((stopped = true), void reader.cancel().catch(() => {})), played: () => bytes }
    },
    beeps: () => void (heard.beeps += 1),
    chime: () => {},
    // (Which one it is, by its first note.)
    notes: (notes) => void heard.tones.push(toneMoments.find((m) => toneSets[0]![m][0]!.freq === notes[0]!.freq) ?? '?'),
    mic: () => 'ok',
    // A tenth of a second of humming at a time, for as long as it is asked to go on.
    async record(seconds, keepGoing, _onLevel, onPiece, onOpen) {
      onOpen?.()
      let tenths = 0
      while (tenths < seconds * 10 && keepGoing()) {
        await sleep(100)
        onPiece?.(new Int16Array(1600).fill(700))
        tenths += 1
      }
      heard.recorded = tenths / 10
      return new Int16Array(tenths * 1600).fill(700)
    },
    async listen(onChunk) {
      heard.listening += 1
      const timer = setInterval(() => onChunk(new Int16Array(3200).fill(900)), 100)
      return () => (clearInterval(timer), void (heard.listening -= 1))
    },
  }
  return { sound, heard }
}

describe('the virtual robot\'s engine against the real server', () => {
  let view: VirtualView
  let bot: VirtualRobot
  const io: { base: string; fetch: typeof fetch; sleep: typeof sleep; sound: VirtualSound | null } = { base: '', fetch, sleep, sound: null }
  const send = (body: Record<string, unknown>) => s.api(`/api/robots/${me.id}/commands`, { body })

  beforeAll(async () => {
    io.base = s.url
    view = blankView()
    bot = new VirtualRobot(io, view)
    await bot.start(me, { show: false })
    await until(() => view.robotName, 'its settings to arrive')
  })
  afterAll(() => bot?.stop())

  it('announces itself, checks in and shows as online', async () => {
    expect(view.power).toBe('on')
    expect(view.link).toBe('ok')
    const r = await until(async () => ((await s.api(`/api/robots/${me.id}`)).json.online ? (await s.api(`/api/robots/${me.id}`)).json : null), 'the robot to be online')
    expect(r.capabilities).toMatchObject({ virtual: true })
    expect(r.state.mode).toBe('idle')
  })

  it('answers a typed question: thinks, speaks (as a caption without a speaker), and rests', async () => {
    bot.type('what is the meaning of life?')
    await until(() => view.mode === 'thinking' || view.saying, 'it to think')
    await until(() => view.saying.includes('forty-two'), 'the reply')
    expect(view.heard).toBe('what is the meaning of life?')
    // The caption follows the voice: part of the way through while it speaks, at the end when done.
    await until(() => view.sayingAt > 0 && view.sayingAt < 1, 'the caption to move along')
    await until(() => view.mode === 'idle' && !view.busy, 'it to finish', 30)
    expect(view.sayingAt).toBe(1)
  })

  it('shows its version in big letters when asked, then its eyes again; ordinary talk has no text', async () => {
    const seen = new Set<string>()
    const watch = setInterval(() => seen.add(view.screen), 20)
    bot.type('what version of the firmware are you running right now?')
    await until(() => view.screen === 'text' && view.card, 'the version on its face')
    expect(view.card).toMatchObject({ title: 'VERSION', lines: [expect.stringMatching(/^\d+\.\d+\.\d+$/)] })
    await until(() => view.mode === 'idle', 'it to have spoken')
    expect(view.screen).toBe('text')
    await until(() => view.screen === 'eyes', 'its eyes to come back')
    seen.clear()
    bot.type('what is the meaning of life?')
    await until(() => view.saying.includes('forty-two') && view.mode === 'idle', 'the answer')
    clearInterval(watch)
    expect([...seen]).not.toContain('text')
  }, 40_000)

  it('does what the portal sends, and reports it done', async () => {
    const sent = (await send({ type: 'expression', name: 'love', seconds: 30 })).json
    await until(() => view.expression === 'love', 'the face to change')
    await send({ type: 'chest', name: 'sparkle', seconds: 30 })
    await until(() => view.chest === 'sparkle', 'the chest to change')
    const n = view.gesture.n
    await send({ type: 'gesture', name: 'wave' })
    await until(() => view.gesture.n > n && view.gesture.name === 'wave', 'the wave')
    await send({ type: 'say', text: 'Hello from the portal.' })
    await until(() => view.saying.includes('Hello from the portal'), 'it to say it')
    const done = await until(async () => {
      const list = (await s.api(`/api/robots/${me.id}/commands`)).json as { id: number; status: string }[]
      return list.find((c) => c.id === sent.id && c.status === 'done')
    }, 'the command to be marked done')
    expect(done.status).toBe('done')
  })

  it('reports a pat, which a real robot\'s stats never see', async () => {
    bot.pat()
    await until(() => count("SELECT COUNT(*) AS n FROM events WHERE type = 'touch' AND robot_id = ?", me.id), 'the pat to reach the server')
    expect((await s.api('/api/stats')).json.pats).toBe(0)
  })

  // What came with 0.13: the virtual robot keeps up with the board (reactions, stories, the show, the speed dial).
  it('has the three touch buttons: each press does what the Buttons page says', async () => {
    const asked = async () => (await s.api(`/api/robots/${me.id}/conversations`)).json.map((c: { heard: string }) => c.heard) as string[]
    const slot = (what: string, text = '') => ({ do: what, text })
    const none = slot('none')
    expect((await s.api('/api/settings/buttons', { method: 'PUT', body: { left: { tap: slot('time'), double: slot('coin'), triple: slot('say', 'roll a dice'), hold: slot('mute') }, center: { tap: slot('sleep'), double: none, triple: none, hold: none } } })).status).toBe(200)
    const internals = bot as unknown as { cfg: { buttons?: { center: object } } }
    await until(() => JSON.stringify(internals.cfg.buttons?.center) === '{"tap":"sleep"}', 'the settings to arrive')
    const press = async (name: 'left' | 'center' | 'right', times = 1, ms = 60) => {
      for (let i = 0; i < times; i++) {
        bot.buttonDown(name)
        await sleep(ms)
        bot.buttonUp(name)
        await sleep(80)
      }
    }
    const rests = () => until(() => view.mode === 'idle' && !view.busy && !view.saying.length, 'it to rest', 20)
    for (const [times, sentence] of [[1, 'what time is it?'], [2, 'flip a coin'], [3, 'roll a dice']] as const) {
      const before = (await asked()).length
      await press('left', times)
      await until(async () => (await asked()).length > before, `"${sentence}" to be answered`)
      expect((await asked())[0]).toBe(sentence)
      await until(() => view.saying, 'the answer')
      await rests()
    }
    await press('left', 1, 900)
    expect(view.muted).toBe(true)
    await press('left', 1, 900)
    expect(view.muted).toBe(false)
    await press('center')
    expect(view.mode).toBe('sleeping')
    await press('center')
    expect(view.mode).toBe('idle')
    // Tap to talk. Without a microphone on the page it waits for something typed; another tap ends that.
    await press('right')
    await until(() => view.typeNow > 0, 'it to listen')
    expect(view.talking).toBe(false)
    await sleep(500)
    await press('right')
    await until(() => view.typeNow === 0, 'it to stop listening')
    await rests()
    // Tapped twice: the same, at once, and then a conversation. Another tap, and it is over.
    await press('right', 2)
    await until(() => view.typeNow > 0, 'it to listen')
    expect(view.talking).toBe(true)
    await sleep(500)
    await press('right')
    await until(() => view.typeNow === 0 && !view.talking, 'the conversation to end')
    await rests()
    // "Try it" on the Buttons page.
    const before = (await asked()).length
    expect((await s.api(`/api/robots/${me.id}/button`, { body: slot('fact') })).status).toBe(200)
    expect((await asked()).length).toBe(before + 1)
    expect((await s.api(`/api/robots/${me.id}/button`, { body: slot('explode') })).status).toBe(400)
    await until(() => view.saying, 'the answer')
    await rests()
  }, 100_000)

  it('says it can do what the newest firmware can, so nothing is held back from it', async () => {
    expect((await s.api(`/api/robots/${me.id}`)).json.capabilities).toMatchObject({ life: 1, show: true, speedtest: true, panels: 1, ticker: 1 })
  })

  it('plays a reaction when patted and when sent one, and a nod of the eyes', async () => {
    await until(() => view.mode === 'idle' && !view.busy, 'it to be free', 30)
    // By itself it fidgets, by chance and more so at night, and says something when it is patted. Each of
    // those takes the face, and would do so in the middle of what is sent here.
    await s.api('/api/settings/quirks', { method: 'PUT', body: { enabled: false } })
    await sleep(2500)
    await until(() => view.mode === 'idle' && !view.busy, 'it to be free again', 30)
    const n = view.scene.n
    bot.pat()
    expect(view.scene).toMatchObject({ name: 'pat', n: n + 1 })
    await send({ type: 'react', name: 'cheer' })
    await until(() => view.scene.name === 'cheer', 'the reaction')
    expect((await send({ type: 'react', name: 'no-such-thing' })).status).toBe(400)
    const e = view.eyes.n
    await send({ type: 'eyes', name: 'nod' })
    await until(() => view.eyes.n > e && view.eyes.name === 'nod', 'the nod')
    // Another face ends a reaction that is still playing: the picture is told to drop it.
    // (A long reaction, with the face sent straight after it, so the one is still playing when the other arrives.)
    await send({ type: 'react', name: 'yawn' })
    await send({ type: 'expression', name: 'love', seconds: 30 })
    await until(() => view.scene.name === '' && view.expression === 'love', 'the reaction to give way')
  })

  it('acts out a story: each scene wears its own chest drawing while it speaks', async () => {
    const seen = new Set<string>()
    const watch = setInterval(() => view.mode === 'speaking' && seen.add(view.chest), 20)
    try {
      bot.type('tell me a story')
      await until(async () => (await s.api('/api/play')).json.robots.find((r: { id: string }) => r.id === me.id)?.show, 'the story to start', 30)
      await until(() => [...seen].some((c) => c !== 'speaking'), 'a scene with its own chest drawing', 60)
      await s.api(`/api/robots/${me.id}/play`, { body: { what: 'stop' } })
      await until(async () => !(await s.api('/api/play')).json.robots.find((r: { id: string }) => r.id === me.id)?.show, 'the story to stop', 30)
      await until(() => view.mode === 'idle' && !view.busy, 'it to rest', 30)
    } finally {
      clearInterval(watch)
    }
  }, 120_000)

  it('plays the show by itself, tells the server, and stops at a pat', async () => {
    const score = [{ k: 'hello', s: [['f', 'love'], ['t', 'HI', 'THERE'], ['w', 300], ['c', 'sparkle'], ['n', 1], ['w', 300], ['k', 'digital'], ['w', 300]] }, { k: 'long', s: [['f', 'excited'], ['w', 30000]] }]
    await send({ type: 'show', score })
    await until(() => view.mode === 'show' && view.screen === 'text', 'the show to begin')
    expect(view.text).toEqual(['HI', 'THERE'])
    await until(() => view.screen === 'neural' && view.chest === 'sparkle', 'the second step')
    await until(() => view.screen === 'clock' && view.clock?.face === 'digital', 'the clock step')
    await until(async () => (await s.api(`/api/robots/${me.id}`)).json.state.mode === 'show', 'the portal to see it playing')
    await until(() => view.expression === 'excited' && view.screen === 'eyes', 'the long act')
    bot.pat()
    await until(() => view.mode === 'idle', 'the show to stop')
    await until(() => count("SELECT COUNT(*) AS n FROM events WHERE type = 'show_end' AND robot_id = ?", me.id), 'the end of the show to reach the server')
    expect((await send({ type: 'show' })).status).toBeLessThan(500)
  })

  it('shows the speed test on its face: the dial, the arrows on its chest, then the result', async () => {
    await until(() => view.mode === 'idle' && !view.busy, 'it to be free', 30)
    await s.api('/api/speedtest', { method: 'POST', body: { agree: true } })
    expect((await s.api('/api/speedtest', { method: 'POST', body: { robotId: me.id } })).status).toBe(200)
    await until(() => view.screen === 'speed' && view.speed, 'the dial', 20)
    await until(() => view.speed?.phase === 'down' && view.speed.mbps > 1 && view.chest === '_matrix', 'the download on the dial')
    await until(() => view.speed?.phase === 'up' && view.speed.mbps > 1, 'the upload on the dial')
    // A pat meanwhile is a reaction for a moment; the dial takes the face back.
    bot.pat()
    await until(() => view.screen === 'speed' && view.scene.name === '', 'the dial to come back')
    const result = await until(() => (view.speed?.phase === 'done' ? view.speed : null), 'the result', 20)
    expect(result.down).toBeGreaterThan(20)
    expect(result.up).toBeGreaterThan(5)
    await until(() => view.saying.length > 0 && view.mode === 'speaking', 'it to say the result', 20)
    await until(() => view.mode === 'idle' && !view.busy && view.screen === 'eyes' && !view.speed, 'the eyes to come back', 40)
  }, 120_000)

  it('has the stopwatch ticking on its face from "start" to "stop", with counting in between', async () => {
    await until(() => view.mode === 'idle' && !view.busy, 'it to be free', 30)
    bot.type('start the stopwatch')
    await until(() => view.screen === 'ticker' && view.ticker?.card.kind === 'stopwatch', 'the stopwatch on its face', 20)
    // It began when it was asked for, not when the words had been said.
    const began = view.ticker!.began
    const r = await until(async () => (await s.api(`/api/robots/${me.id}`)).json.ticker, 'the portal to know')
    expect(Math.abs(r.began - began)).toBeLessThan(3000)
    await send({ type: 'ticker', on: true, kind: 'count', label: '', total: 2, from: 1 })
    await until(() => view.ticker?.card.kind === 'count', 'the counting')
    await until(() => view.screen === 'ticker' && view.ticker?.card.kind === 'stopwatch', 'the stopwatch to be back')
    expect(Math.abs(view.ticker!.began - began)).toBeLessThan(1500)
    bot.type('stop the stopwatch')
    await until(() => view.screen === 'text' && view.card?.title === 'STOPWATCH', 'the time it took', 20)
    await until(() => view.screen === 'eyes' && !view.ticker, 'the eyes to come back', 20)
  }, 100_000)

  it('shows a picture on its face until it is taken away, and the song that is playing', async () => {
    await until(() => view.mode === 'idle' && !view.busy && view.screen === 'eyes', 'it to be free', 40)
    const dots = Buffer.alloc(240 * 240 * 2, 0x5a)
    const up = await fetch(`${s.url}/api/pictures?name=Our%20logo`, { method: 'POST', body: dots, headers: { 'content-type': 'application/octet-stream', origin: s.url } })
    expect(up.status).toBe(200)
    const picture = await up.json() as { id: string; name: string }
    expect(picture.name).toBe('Our logo')
    await send({ type: 'picture', on: true, picture: picture.id })
    await until(() => view.screen === 'picture' && view.picture, 'the picture')
    expect(Buffer.from(view.picture!).equals(dots)).toBe(true)
    await until(async () => (await s.api(`/api/robots/${me.id}`)).json.state.picture === picture.id, 'the portal to know')
    await send({ type: 'picture', on: false })
    await until(() => view.screen === 'eyes' && !view.picture, 'the eyes to come back')
    await send({ type: 'playing', on: true, title: ['SULTANS OF SWING'], artist: ['DIRE STRAITS'], duration: 348, at: 60, sent: Date.now() })
    await until(() => view.screen === 'playing' && view.song, 'the song')
    expect(Math.abs(Date.now() - view.song!.began - 60_000)).toBeLessThan(6000)
    const song = await until(async () => (await s.api(`/api/robots/${me.id}`)).json.song, 'the portal to know the song')
    expect(song).toMatchObject({ title: ['SULTANS OF SWING'], duration: 348 })
    // A pat takes it away.
    bot.pat()
    await until(() => view.screen === 'eyes' && !view.song, 'the eyes to come back', 20)
    expect((await s.api(`/api/pictures/${picture.id}`, { method: 'DELETE' })).status).toBe(200)
  }, 60_000)

  it('without arms or a chest, says so to the server and leaves them still', async () => {
    await bot.setParts({ ...bot.parts, arms: false, chest: 'none' })
    const r = await until(async () => {
      const got = (await s.api(`/api/robots/${me.id}`)).json
      return got.capabilities.servos === false ? got : null
    }, 'the new parts to reach the server')
    expect(r.capabilities.matrix).toBe(false)
    const n = view.gesture.n
    await send({ type: 'gesture', name: 'wave' })
    await sleep(1500)
    expect(view.gesture.n).toBe(n)
    await bot.setParts({ ...bot.parts, arms: true, chest: 'max7219' })
  })

  it('hears its wake word through the page\'s microphone, answers, and keeps listening', async () => {
    const ears = wakeStandIn(speech.server)
    const { sound, heard } = standInSound()
    io.sound = sound
    expect((await s.api('/api/settings/wake', { method: 'PUT', body: { ...(await s.api('/api/settings')).json.wake, enabled: true, followUp: false } })).status).toBe(200)
    await until(() => view.wake === 'listening', 'the wake word to be listening', 20)
    expect(ears.sockets).toBe(1)
    ears.arm('what is the meaning of life?')
    await until(() => view.mode === 'listening', 'it to hear the wake word')
    expect(heard.tones).toEqual(['start'])
    await until(() => view.saying.includes('forty-two'), 'the reply')
    expect(view.heard).toBe('what is the meaning of life?')
    await until(() => view.mode === 'idle' && !view.busy, 'it to finish', 30)
    // The reply's voice came out of the "speaker", and the same listening session is told to carry on.
    expect(heard.played).toBeGreaterThan(1000)
    await until(() => ears.controls.some((c) => c.includes('reset')), 'it to listen for the wake word again')
    expect(ears.sockets).toBe(1)
    expect(view.wake).toBe('listening')

    // Called by name with conversations on: it goes on listening, without the wake word.
    await s.api('/api/settings/wake', { method: 'PUT', body: { ...(await s.api('/api/settings')).json.wake, followUp: true } })
    await sleep(3500)
    await until(() => view.wake === 'listening' && ears.sockets === 2, 'it to listen with the new setting', 20)
    ears.controls.length = 0
    ears.arm('tell me a joke')
    await until(() => view.talking && view.mode === 'listening', 'it to hear the wake word')
    await until(() => ears.controls.some((c) => c.includes('"listen"')), 'it to listen on', 30)
    await until(() => view.talking && view.mode === 'listening', 'it to show that')
    bot.conversation()
    await until(() => ears.controls.some((c) => c.includes('reset')) && view.mode === 'idle', 'the conversation to end')

    // Switched off in the portal: the microphone is let go.
    await s.api('/api/settings/wake', { method: 'PUT', body: { ...(await s.api('/api/settings')).json.wake, enabled: false } })
    await until(() => view.wake === 'off' && heard.listening === 0, 'the microphone to be let go')
    io.sound = null
  })

  it('stops recording when the server has heard the end of the sentence, long before the longest it may listen', async () => {
    const { sound, heard } = standInSound()
    io.sound = sound
    speech.heard = 'what is the meaning of life?'
    await until(() => view.recordSeconds === 30 && view.mode === 'idle' && !view.busy, 'it to be ready')
    view.saying = ''
    bot.talkClick()
    await until(() => view.recording, 'it to record')
    await until(() => view.saying.includes('forty-two'), 'the reply', 20)
    // The stand-in speech service calls a sentence over after a second and a half.
    expect(heard.recorded).toBeGreaterThanOrEqual(1.5)
    expect(heard.recorded).toBeLessThan(5)
    expect(heard.tones).toEqual(['start', 'heard'])
    await until(() => view.mode === 'idle' && !view.busy, 'it to finish', 30)
    // Nobody speaks: a tone for that, and no "I didn't catch that".
    speech.heard = ''
    heard.tones = []
    view.saying = ''
    bot.talkClick()
    await until(() => heard.tones.includes('nothing'), 'it to give up', 20)
    expect(heard.tones).toEqual(['start', 'nothing'])
    expect(view.saying).toBe('')
    // With that one switched off it says it in words again.
    const voice = (await s.api('/api/settings')).json.voice
    expect((await s.api('/api/settings/voice', { method: 'PUT', body: { ...voice, tones: { ...voice.tones, nothing: false } } })).status).toBe(200)
    await until(() => !bot['cfg'].tones?.nothing.length, 'the new setting to arrive')
    heard.tones = []
    bot.talkClick()
    await until(() => view.saying, 'it to say so', 20)
    expect(heard.tones).toEqual(['start'])
    await until(() => view.mode === 'idle' && !view.busy, 'it to finish', 30)
    await s.api('/api/settings/voice', { method: 'PUT', body: voice })
    await until(() => bot['cfg'].tones?.nothing.length, 'the setting to come back')
    io.sound = null
  })

  const rests = () => until(() => view.mode === 'idle' && !view.busy && !view.talking && !view.recording, 'it to rest', 30)
  const asked = async () => (await s.api(`/api/robots/${me.id}/conversations`)).json.map((c: { heard: string }) => c.heard) as string[]

  it('has a conversation: a second click on Talk, and it listens after every answer until nobody speaks', async () => {
    const { sound, heard } = standInSound(500)
    io.sound = sound
    await rests()
    const before = (await asked()).length
    speech.heard = 'what is the meaning of life?'
    view.saying = ''
    bot.talkClick()
    await until(() => view.recording, 'it to record')
    bot.talkClick()
    expect(view).toMatchObject({ recording: true, talking: true })
    await until(() => view.saying.includes('forty-two'), 'the first answer', 20)
    speech.heard = 'tell me a joke'
    await until(() => view.recording, 'it to listen again by itself', 20)
    expect(view.talking).toBe(true)
    await until(() => view.mode === 'speaking', 'the second answer', 20)
    speech.heard = ''
    await until(() => view.recording, 'it to listen once more', 20)
    await rests()
    // Its turn, your turn: each time it listens, each time it heard you, and that nobody went on.
    expect(heard.tones).toEqual(['start', 'heard', 'start', 'heard', 'start', 'nothing'])
    expect((await asked()).length).toBe(before + 2)
    expect(heard.played).toBeGreaterThan(1000)
    // And that was the end of it.
    await sleep(2500)
    expect(view.recording).toBe(false)
  }, 60_000)

  it('ends a conversation with its button, or with a goodbye', async () => {
    speech.heard = 'what is the meaning of life?'
    await rests()
    const before = (await asked()).length
    bot.conversation()
    await until(() => view.recording && view.talking, 'the conversation to begin')
    bot.conversation()
    await rests()
    expect((await asked()).length).toBe(before)
    bot.conversation()
    await until(() => view.saying.includes('forty-two') || view.mode === 'speaking', 'the answer', 20)
    speech.heard = 'that\'s all'
    await until(async () => (await asked())[0] === 'that\'s all', 'the goodbye', 30)
    await rests()
    await sleep(2500)
    expect(view.recording).toBe(false)
  }, 60_000)

  it('plays twenty questions without a press for every answer', async () => {
    await rests()
    const before = (await asked()).length
    speech.heard = 'let\'s play twenty questions'
    bot.talkClick()
    await until(() => view.recording, 'it to record')
    await until(() => view.mode === 'thinking' || view.mode === 'speaking', 'it to hear that', 20)
    speech.heard = 'no'
    await until(async () => (await asked()).length >= before + 4, 'three answers, none of them asked for with a button', 50)
    speech.heard = 'stop'
    await until(async () => (await asked())[0] === 'stop', 'the end of the game', 30)
    await rests()
  }, 100_000)

  it('listens after what it is saying when the server asks for that meanwhile (a game begun in the portal)', async () => {
    speech.heard = 'no'
    await rests()
    const before = (await asked()).length
    await s.api(`/api/robots/${me.id}/play`, { body: { what: 'game', text: 'let\'s play twenty questions' } })
    await until(async () => (await asked()).length >= before + 3, 'two answers', 50)
    speech.heard = 'stop'
    await until(async () => (await asked())[0] === 'stop', 'the end of the game', 30)
    await rests()
    // Sent while it is in the middle of a sentence.
    speech.heard = ''
    await send({ type: 'say', text: 'This is a rather long sentence, so that there is time to ask for something else while it is still being said.' })
    await until(() => view.mode === 'speaking', 'it to speak')
    bot['todo'].push({ id: 999_999, type: 'listen' } as never)
    await until(() => view.recording, 'it to listen after that', 20)
    await rests()
    io.sound = null
  }, 100_000)

  it('stops when another window becomes the robot', async () => {
    const other = await switchOn()
    await until(() => view.link === 'elsewhere', 'it to notice')
    expect(view.power).toBe('off')
    me = other
  })

  it('stops for good when the robot is removed', async () => {
    await bot.start(me, { show: false })
    await until(() => view.robotName, 'it to start again')
    await s.api(`/api/robots/${me.id}`, { method: 'DELETE' })
    await until(() => view.link === 'removed', 'it to notice')
    expect(view.power).toBe('off')
  })
})
