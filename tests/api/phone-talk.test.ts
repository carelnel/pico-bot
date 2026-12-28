// Talking to a robot through a phone: the page's recording goes up in pieces, the robot says the answer.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error -- plain scripts, no types
import { startSpeech } from '../../scripts/robot-check.mjs'
import { robot, startServer } from './server'
import type { TestServer } from './server'

const piece = Buffer.alloc(6400, 1) // a fifth of a second
interface Command { type: string; name?: string; text?: string; audio?: unknown }

describe('talking to a robot through a phone', () => {
  let s: TestServer
  let speech: { heard: string; port: number; close: () => void }
  let pico: ReturnType<typeof robot>
  const at = '/api/robots/pb-pico'
  const listen = (talk: string, first = false, headers: Record<string, string> = {}, path = at) => s.api(`${path}/listen`, { raw: piece, headers: { 'content-type': 'application/octet-stream', 'x-talk': talk, ...(first ? { 'x-first': '1' } : {}), ...headers } })
  /** Speaks until the server has heard the end of it; answers how many pieces that took. */
  async function speak(talk: string, headers: Record<string, string> = {}): Promise<number> {
    for (let n = 0; n < 100; n++) {
      const r = await listen(talk, n === 0, headers)
      expect(r.status).toBe(200)
      if (r.json.end) return n + 1
    }
    throw new Error('It never heard the end')
  }
  const heard = (talk: string, more: object = {}, headers: Record<string, string> = {}) => s.api(`${at}/heard`, { body: { talk, ...more }, headers })
  /** What the robot is handed when it checks in. */
  const fetched = async (): Promise<Command[]> => {
    const got: Command[] = []
    for (let i = 0; i < 3; i++) got.push(...(await pico.beat()).json.commands.map((c: { payload?: Command } & Command) => c.payload ?? c))
    return got
  }

  beforeAll(async () => {
    speech = await startSpeech()
    s = await startServer({ SPEECH_URL: `http://127.0.0.1:${speech.port}` })
    pico = robot(s, 'pb-pico')
    await pico.pair()
    await fetched()
  })
  afterAll(async () => {
    await s.stop()
    speech.close()
  })

  it('stops when the speaker does, and the robot says the answer', async () => {
    speech.heard = 'what time is it'
    expect(await speak('aaaaaaaa01')).toBeLessThan(30)
    expect((await fetched())[0]).toMatchObject({ type: 'expression', name: 'listening' })
    const r = await heard('aaaaaaaa01')
    expect(r.status).toBe(200)
    expect(r.json.heard).toBe('what time is it')
    const got = await fetched()
    const said = got.find((c) => c.type === 'say')
    expect(said?.text).toBe(r.json.say)
    expect(said?.audio).toBeTruthy()
    // It is a conversation like any other, and says how it came in.
    const [last] = (await s.api(`${at}/conversations`)).json
    expect(last).toMatchObject({ heard: 'what time is it', reply: r.json.say })
    expect(JSON.stringify(last)).toContain('"how":"phone"')
    // Answered once.
    expect((await heard('aaaaaaaa01')).status).toBe(410)
  })

  it('can be ended by hand, before the pause', async () => {
    speech.heard = 'tell me a joke'
    await listen('aaaaaaaa02', true)
    expect((await heard('aaaaaaaa02')).json.heard).toBe('tell me a joke')
    expect((await fetched()).some((c) => c.type === 'say')).toBe(true)
  })

  it('says nothing when nobody spoke, or it was not meant after all', async () => {
    speech.heard = ''
    await speak('aaaaaaaa03')
    expect((await heard('aaaaaaaa03')).json).toEqual({ heard: '', say: '' })
    speech.heard = 'delete everything'
    await listen('aaaaaaaa04', true)
    expect((await heard('aaaaaaaa04', { cancel: true })).json).toEqual({ heard: '', say: '' })
    const got = await fetched()
    expect(got.some((c) => c.type === 'say')).toBe(false)
    expect(got.at(-1)).toMatchObject({ type: 'expression', name: 'neutral' })
    expect((await s.api(`${at}/conversations`)).text).not.toContain('delete everything')
  })

  it('keeps two phones apart, and turns away a crowd', async () => {
    speech.heard = 'flip a coin'
    const phones = ['bbbbbbbb01', 'bbbbbbbb02', 'bbbbbbbb03', 'bbbbbbbb04']
    for (const p of phones) expect((await listen(p, true)).status).toBe(200)
    expect((await listen('bbbbbbbb05', true)).status).toBe(429)
    for (const p of phones) expect((await heard(p)).json.heard).toBe('flip a coin')
    expect((await listen('no', true)).status).toBe(400)
    expect((await listen('bbbbbbbb06', true, {}, '/api/robots/pb-nobody')).status).toBe(404)
  })

  it('is refused to another website', async () => {
    expect((await listen('cccccccc01', true, { origin: 'http://evil.example' })).status).toBe(403)
    expect((await heard('cccccccc01', {}, { origin: 'http://evil.example' })).status).toBe(403)
  })

  it('answers a guest the way a guest is answered', async () => {
    await s.api('/api/lists/shopping', { body: { text: 'surprise cake' } })
    const cookieOf = (h: Headers) => (h.get('set-cookie') ?? '').split(';')[0] ?? ''
    const owner = cookieOf((await s.api('/api/auth/password', { method: 'PUT', body: { next: 'correct horse' } })).headers)
    expect((await listen('dddddddd01', true)).status).toBe(401)
    const link = (await s.api('/api/guests', { body: { name: 'Housemate', robots: ['pb-pico'], days: 1 }, headers: { cookie: owner } })).json
    const cookie = cookieOf((await s.api('/api/auth/guest', { body: { token: link.token } })).headers)
    speech.heard = 'what is on my shopping list'
    await speak('dddddddd02', { cookie })
    const theirs = (await heard('dddddddd02', {}, { cookie })).json
    expect(theirs.heard).toBe('what is on my shopping list')
    expect(theirs.say).not.toMatch(/cake/)
    await speak('dddddddd03', { cookie: owner })
    expect((await heard('dddddddd03', {}, { cookie: owner })).json.say).toMatch(/cake/)
  })
})

describe('without a speech service', () => {
  it('says so, instead of "nothing was said"', async () => {
    // A port that nobody listens on.
    const probe = createServer()
    await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done))
    const { port } = probe.address() as AddressInfo
    await new Promise((done) => probe.close(done))
    const s = await startServer({ SPEECH_URL: `http://127.0.0.1:${port}` })
    try {
      await robot(s, 'pb-pico').pair()
      await s.api('/api/robots/pb-pico/listen', { raw: piece, headers: { 'content-type': 'application/octet-stream', 'x-talk': 'eeeeeeee01', 'x-first': '1' } })
      const r = await s.api('/api/robots/pb-pico/heard', { body: { talk: 'eeeeeeee01' } })
      expect([r.status, r.json.statusMessage]).toEqual([503, expect.stringMatching(/speech service/)])
    } finally {
      await s.stop()
    }
  })
})
