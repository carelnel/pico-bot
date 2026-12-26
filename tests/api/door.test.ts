import { createHash, createHmac, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { Agent, request } from 'node:https'
import { connect as plain } from 'node:net'
import type { Socket } from 'node:net'
import { join } from 'node:path'
import { connect } from 'node:tls'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { robot, startServer } from './server'
import type { TestServer } from './server'

// The robots' door is what gets put on the internet (through Tailscale Funnel), so these tests are
// the ones that say what a stranger can and can't do there.

const FUNNEL = { 'tailscale-funnel-request': '?1' }

/** A request to the door, trusting only the certificate the server made for itself. */
function knock(s: TestServer, path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const ca = readFileSync(join(s.dataDir, 'door-cert.pem'))
  const body = init.body === undefined ? undefined : JSON.stringify(init.body)
  return new Promise<{ status: number; text: string; json: Record<string, unknown> | null; door: boolean }>((done, fail) => {
    const req = request({ host: '127.0.0.1', port: s.doorPort, path, method: init.method ?? (body ? 'POST' : 'GET'), ca, servername: 'pico-bot', agent: false,
      headers: { ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}), ...init.headers } }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d))
      res.on('end', () => {
        let json = null
        try {
          json = JSON.parse(text)
        } catch { /* not JSON */ }
        done({ status: res.statusCode ?? 0, text, json, door: res.headers['x-pico-door'] === '1' })
      })
    })
    req.on('error', fail)
    req.end(body)
  })
}

describe('the robots\' door', () => {
  let s: TestServer
  let pico: ReturnType<typeof robot>
  beforeAll(async () => {
    s = await startServer()
    pico = robot(s, 'pb-door')
    await pico.pair()
    await pico.beat()
  })
  afterAll(() => s.stop())

  it('speaks TLS with a certificate of its own that a robot can pin', async () => {
    const pem = readFileSync(join(s.dataDir, 'door-cert.pem'), 'utf8')
    const cert = new X509Certificate(pem)
    expect(cert.subject).toContain('CN=pico-bot')
    expect(cert.checkHost('pico-bot')).toBe('pico-bot')
    expect(cert.verify(cert.publicKey)).toBe(true)
    expect(new Date(cert.validTo).getFullYear()).toBeGreaterThan(2045)
    // Anyone else's certificate is refused by a client that trusts only this one, and TLS 1.1 is not spoken.
    const old = await new Promise<string>((done) => {
      const t = connect({ host: '127.0.0.1', port: s.doorPort, ca: pem, servername: 'pico-bot', maxVersion: 'TLSv1.1', minVersion: 'TLSv1' })
      t.on('secureConnect', () => done('connected'))
      t.on('error', () => done('refused'))
    })
    expect(old).toBe('refused')
    // The key stays where it is over a restart, or every robot's pin would break.
    expect((await s.api('/api/away')).json.door).toMatchObject({ open: true, port: s.doorPort, problem: null })
  })

  it('has the robots\' routes and nothing else, with or without a portal password', async () => {
    for (const path of ['/', '/away', '/api/settings', '/api/robots', '/api/away', '/api/auth', '/api/backup', '/api/notify?text=hello', '/api/discovery', '/api/device/hello', '/api/device/../settings', '/api/device/%2e%2e/settings', '/api/device//heartbeat', '/api/device/firmware/../../settings', '/_nuxt/x.js']) {
      const with_ = await knock(s, path, { headers: pico.headers })
      expect([path, with_.status]).toEqual([path, 404])
      expect(with_.text).not.toMatch(/<html|robotName|anthropic/i)
    }
    const post = await knock(s, '/api/settings/ai', { method: 'PUT', headers: pico.headers, body: { robotName: 'Mallory' } })
    expect(post.status).toBe(404)
    expect((await s.api('/api/settings')).json.ai.robotName).not.toBe('Mallory')
  })

  it('lets a paired robot do there what it does at home', async () => {
    const beat = await knock(s, '/api/device/heartbeat', { headers: pico.headers, body: { state: { mode: 'idle', uptime: 20 } } })
    expect(beat.status).toBe(200)
    expect(beat.door).toBe(true)
    const seen = (await s.api('/api/away')).json.robots.find((r: { id: string }) => r.id === 'pb-door')
    expect(seen).toMatchObject({ online: true, secure: true, link: 'door' })
    // Through the tunnel the same check-in is marked as away, whatever the robot itself says.
    await knock(s, '/api/device/heartbeat', { headers: { ...pico.headers, ...FUNNEL }, body: { state: { mode: 'idle', uptime: 22, link: 'home' } } })
    expect((await s.api('/api/away')).json.robots.find((r: { id: string }) => r.id === 'pb-door').link).toBe('away')
    // The speed test's dial reads its lines here too (nothing runs, so the answer is short).
    expect((await knock(s, '/api/device/speedtest', { method: 'GET', headers: pico.headers })).status).toBe(200)
    // What it plays and shows has to come through as well.
    expect((await knock(s, '/api/device/music/noise?kind=nothing', { method: 'GET', headers: pico.headers })).json!.statusMessage).not.toBe('Not here.')
    expect((await knock(s, '/api/device/music/spotify', { method: 'GET', headers: pico.headers })).json!.statusMessage).toMatch(/^Spotify doesn't play/)
    expect((await knock(s, '/api/device/picture?id=none', { method: 'GET', headers: pico.headers })).json!.statusMessage).toBe('That picture is not there any more.')
    expect((await knock(s, '/api/device/wake/feed', { headers: pico.headers, body: {} })).status).toBe(404)
    // And on the plain port it is marked as not encrypted.
    await pico.beat({ state: { mode: 'idle', uptime: 24, secure: true } })
    expect((await s.api('/api/away')).json.robots.find((r: { id: string }) => r.id === 'pb-door')).toMatchObject({ secure: false, link: 'home' })
  })

  it('turns strangers away before anything of theirs is read', async () => {
    expect((await knock(s, '/api/device/heartbeat', { body: {} })).status).toBe(401)
    expect((await knock(s, '/api/device/heartbeat', { body: {}, headers: { 'x-robot-id': 'pb-door', authorization: 'Bearer a-guess-at-the-secret-0123' } })).status).toBe(401)
    // No pairing can be started from outside: a newcomer's hello is not even looked at.
    const waiting = (await s.api('/api/discovery')).json.pending.length
    const hello = await knock(s, '/api/device/announce', { body: { id: 'pb-stranger', secret: 'a-secret-of-its-very-own-000000', name: 'Hello from the internet' } })
    expect(hello.status).toBe(401)
    expect((await s.api('/api/discovery')).json.pending).toHaveLength(waiting)
    // A robot that is only waiting for its code is a stranger here too.
    const waiter = robot(s, 'pb-waiter')
    await waiter.hello()
    expect((await knock(s, '/api/device/heartbeat', { body: {}, headers: waiter.headers })).status).toBe(401)
    // The robot in the browser is the portal's own page: its secret opens nothing here.
    const page = (await s.api('/api/virtual', { method: 'POST' })).json as { id: string; secret: string }
    const asPage = { 'x-robot-id': page.id, authorization: `Bearer ${page.secret}` }
    expect((await s.api('/api/device/heartbeat', { headers: asPage, body: {} })).status).not.toBe(401)
    expect((await knock(s, '/api/device/heartbeat', { body: {}, headers: asPage })).status).toBe(401)
    await s.api(`/api/robots/${page.id}`, { method: 'DELETE' })
    // A paired robot can say hello for itself, and for nobody else.
    expect((await knock(s, '/api/device/announce', { headers: pico.headers, body: { id: 'pb-door', secret: pico.secret, name: 'pb-door' } })).status).toBe(200)
    expect((await knock(s, '/api/device/announce', { headers: pico.headers, body: { id: 'pb-other', secret: 'another-secret-altogether-00000', name: 'x' } })).status).toBe(403)
    expect((await s.api('/api/discovery')).json.pending.some((r: { id: string }) => r.id === 'pb-other')).toBe(false)
  })

  it('slows down a run of wrong guesses', async () => {
    const guess = () => knock(s, '/api/device/heartbeat', { body: {}, headers: { 'x-robot-id': 'pb-door', authorization: 'Bearer wrong-wrong-wrong-wrong-wrong' } })
    await Promise.all(Array.from({ length: 25 }, guess))
    const started = Date.now()
    expect((await guess()).status).toBe(401)
    expect(Date.now() - started).toBeGreaterThan(1500)
    // The robot itself is not held up by them.
    const mine = Date.now()
    expect((await knock(s, '/api/device/heartbeat', { headers: pico.headers, body: { state: { mode: 'idle' } } })).status).toBe(200)
    expect(Date.now() - mine).toBeLessThan(1000)
  })

  it('keeps room for its robots when strangers fill it with connections that say nothing', async () => {
    const ca = readFileSync(join(s.dataDir, 'door-cert.pem'))
    // A robot's own connection, kept open between check-ins as the firmware keeps it.
    const agent = new Agent({ keepAlive: true, maxSockets: 1 })
    const beat = () => new Promise<{ status: number; reused: boolean }>((done, fail) => {
      const body = JSON.stringify({ state: { mode: 'idle' } })
      const req = request({ host: '127.0.0.1', port: s.doorPort, path: '/api/device/heartbeat', method: 'POST', ca, servername: 'pico-bot', agent,
        headers: { ...pico.headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
        res.resume()
        res.on('end', () => done({ status: res.statusCode ?? 0, reused: req.reusedSocket }))
      })
      req.on('error', fail)
      req.end(body)
    })
    expect((await beat()).status).toBe(200)
    // More silent connections than the door has places: some that never start TLS, some that do and then say nothing.
    const strangers: Socket[] = []
    for (let i = 0; i < 320; i++) {
      const t = i % 2 ? plain(s.doorPort, '127.0.0.1') : connect({ host: '127.0.0.1', port: s.doorPort, rejectUnauthorized: false })
      t.on('error', () => {})
      strangers.push(t)
    }
    await new Promise((r) => setTimeout(r, 1500))
    try {
      // The connection the robot already had is still its own...
      expect(await beat()).toEqual({ status: 200, reused: true })
      // ...and a robot that arrives now gets in as well.
      expect((await knock(s, '/api/device/heartbeat', { headers: pico.headers, body: { state: { mode: 'idle' } } })).status).toBe(200)
      // The strangers who waited longest were the ones to go.
      expect(strangers.filter((t) => t.destroyed || t.readyState !== 'open').length).toBeGreaterThan(150)
    } finally {
      for (const t of strangers) t.destroy()
      agent.destroy()
    }
  })

  it('hangs up on a connection that never says who it is', { timeout: 40_000 }, async () => {
    const started = Date.now()
    const waited = await new Promise<number>((done) => {
      const t = connect({ host: '127.0.0.1', port: s.doorPort, rejectUnauthorized: false })
      t.on('error', () => {})
      t.on('close', () => done(Date.now() - started))
    })
    expect(waited).toBeGreaterThan(10_000)
    expect(waited).toBeLessThan(30_000)
  })

  it('answers the portal\'s own test, and gives the wake word a way through', async () => {
    const nonce = 'ab'.repeat(16)
    const a = await knock(s, `/api/device/door?n=${nonce}`)
    expect(a.json).toMatchObject({ door: true })
    expect(a.json!.proof).toMatch(/^[0-9a-f]{64}$/)
    expect((await knock(s, '/api/device/door?n=short')).json!.proof).toBeNull()
    const upgrade = (headers: Record<string, string>) => new Promise<string>((done) => {
      const ca = readFileSync(join(s.dataDir, 'door-cert.pem'))
      const t = connect({ host: '127.0.0.1', port: s.doorPort, ca, servername: 'pico-bot' }, () => {
        t.write(`GET /api/device/wake HTTP/1.1\r\nHost: pico-bot\r\nConnection: Upgrade\r\nUpgrade: picobot-wake\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`)
      })
      let got = ''
      t.on('data', (d) => {
        got += d
        if (got.includes('\r\n\r\n') && got.startsWith('HTTP/1.1 101')) {
          t.write(`${JSON.stringify({ id: 'pb-door', secret: pico.secret, rate: 16000 })}\n`)
          if (got.split('\r\n\r\n')[1]?.includes('\n')) t.destroy()
        }
      })
      t.on('close', () => done(got))
      t.on('error', () => done(got))
      setTimeout(() => t.destroy(), 4000)
    })
    expect(await upgrade({})).toMatch(/^HTTP\/1\.1 404/)
    const mine = await upgrade(pico.headers)
    expect(mine).toMatch(/^HTTP\/1\.1 101/)
    // The first line after the switch is the wake word service's own answer (it is off on this server).
    expect(mine.split('\r\n\r\n')[1]).toMatch(/^\{.*"ok":/)
  })
})

describe('a robot that is lost', () => {
  // The wake word connection is one long conversation, so taking a robot's place away in the
  // portal has to end it there and then. (A stand-in for the speech service keeps it open.)
  const speech = createServer()
  let s: TestServer
  beforeAll(async () => {
    speech.on('upgrade', (req, socket) => {
      const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
      socket.on('error', () => {})
    })
    await new Promise<void>((done) => speech.listen(0, '127.0.0.1', done))
    s = await startServer({ SPEECH_URL: `http://127.0.0.1:${(speech.address() as { port: number }).port}` })
  })
  afterAll(async () => {
    await s.stop()
    speech.closeAllConnections()
    speech.close()
  })

  it('is no longer listened to once it is removed in the portal', { timeout: 30_000 }, async () => {
    const lost = robot(s, 'pb-lost')
    await lost.pair()
    expect((await s.api('/api/settings/wake', { method: 'PUT', body: { enabled: true } })).status).toBe(200)
    const ca = readFileSync(join(s.dataDir, 'door-cert.pem'))
    let got = ''
    let closedAt = 0
    const t = connect({ host: '127.0.0.1', port: s.doorPort, ca, servername: 'pico-bot' }, () => {
      t.write(`GET /api/device/wake HTTP/1.1\r\nHost: pico-bot\r\nConnection: Upgrade\r\nUpgrade: picobot-wake\r\nX-Robot-Id: ${lost.id}\r\nAuthorization: Bearer ${lost.secret}\r\n\r\n${JSON.stringify({ id: lost.id, secret: lost.secret, rate: 16000 })}\n`)
    })
    t.on('data', (d) => (got += d))
    t.on('error', () => {})
    t.on('close', () => (closedAt = Date.now()))
    const keepAlive = setInterval(() => !t.destroyed && t.write(Buffer.from([0x4a, 15, 0, ...Buffer.from('{"type":"ping"}')])), 1000)
    try {
      await new Promise((r) => setTimeout(r, 6000))
      expect(got).toContain('"ok":true')
      expect(closedAt).toBe(0)
      const removed = Date.now()
      expect((await s.api(`/api/robots/${lost.id}`, { method: 'DELETE' })).status).toBeLessThan(300)
      await new Promise((r) => setTimeout(r, 5000))
      expect(closedAt).toBeGreaterThan(removed)
      // And its secret opens nothing any more.
      expect((await knock(s, '/api/device/heartbeat', { headers: lost.headers, body: {} })).status).toBe(401)
    } finally {
      clearInterval(keepAlive)
      t.destroy()
    }
  })
})

describe('the portal\'s own port and the internet', () => {
  let s: TestServer
  let pico: ReturnType<typeof robot>
  beforeAll(async () => {
    s = await startServer()
    pico = robot(s, 'pb-home')
    await pico.pair()
  })
  afterAll(() => s.stop())

  it('refuses everything that comes in through a tunnel pointed at it by mistake', async () => {
    for (const path of ['/', '/away', '/api/settings', '/api/robots', '/api/health', '/api/notify?text=hi', '/api/device/hello']) {
      const r = await s.api(path, { headers: FUNNEL })
      expect([path, r.status]).toEqual([path, 403])
      expect(r.text).not.toMatch(/<html|robotName/i)
    }
    expect((await s.api('/api/device/heartbeat', { body: { state: {} }, headers: { ...pico.headers, ...FUNNEL } })).status).toBe(403)
    expect((await s.api('/api/device/announce', { body: { id: 'pb-far', secret: 'a-secret-from-far-away-00000000' }, headers: FUNNEL })).status).toBe(403)
    expect((await s.api('/api/settings/ai', { method: 'PUT', body: { robotName: 'Mallory' }, headers: FUNNEL })).status).toBe(403)
    expect((await s.api('/api/settings')).status).toBe(200)
  })

  it('proves to a robot that it is its own server, without the secret being sent', async () => {
    const nonce = '0123456789abcdef0123456789abcdef'
    const mine = await s.api('/api/device/hello', { body: { id: 'pb-home', nonce } })
    const key = createHash('sha256').update(pico.secret).digest('hex')
    expect(mine.json.proof).toBe(createHmac('sha256', key).update(nonce).digest('hex'))
    // Somebody who doesn't know the secret learns nothing: a robot nobody knows gets a proof as well.
    const nobody = await s.api('/api/device/hello', { body: { id: 'pb-nobody', nonce } })
    expect(nobody.status).toBe(200)
    expect(nobody.json.proof).toMatch(/^[0-9a-f]{64}$/)
    expect(nobody.json.proof).not.toBe(mine.json.proof)
    expect((await s.api('/api/device/hello', { body: { id: 'pb-nobody', nonce } })).json.proof).toBe(nobody.json.proof)
    expect((await s.api('/api/device/hello', { body: { id: 'pb-home', nonce: 'not hex' } })).status).toBe(400)
  })

  it('takes an away address only if it is an https name, and hands robots what they need', async () => {
    const save = (body: unknown) => s.api('/api/settings/away', { method: 'PUT', body })
    for (const url of ['http://robot.example.ts.net', 'https://192.168.1.20', 'https://user:pw@robot.example.ts.net', 'https://robot.example.ts.net/portal', 'ftp://robot.example.ts.net', 'robot']) {
      expect([url, (await save({ url })).status]).toEqual([url, 400])
    }
    // Off, as it comes: a robot is told nothing that would change how it connects.
    const before = (await pico.beat()).json.config.link
    expect(before).toMatchObject({ away: '', tls: false, cert: '', door: s.doorPort })
    expect((await save({ url: 'robot.example.ts.net', enabled: true, homeTls: true })).status).toBe(200)
    const link = (await pico.beat()).json.config.link
    expect(link.away).toBe('https://robot.example.ts.net')
    expect(link.tls).toBe(true)
    // The certificate it is told to accept at home is the door's own.
    const cert = new X509Certificate(readFileSync(join(s.dataDir, 'door-cert.pem')))
    expect(link.cert).toBe(cert.raw.toString('base64'))
    expect((await s.api('/api/away/try', { body: { robotId: 'pb-home', to: 'away' } })).status).toBe(409) // firmware 0.10 can't
    expect((await s.api('/api/away/test', { body: { url: 'http://not-https.example' } })).status).toBe(400)
  })
})
