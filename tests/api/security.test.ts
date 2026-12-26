import { createServer } from 'node:http'
import { connect } from 'node:net'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { robot, startServer } from './server'
import type { TestServer } from './server'

const cookieOf = (headers: Headers) => (headers.get('set-cookie') ?? '').split(';')[0] ?? ''

describe('robots and the things only they may fetch', () => {
  let s: TestServer
  beforeAll(async () => void (s = await startServer()))
  afterAll(() => s.stop())

  it('plays rain at the pace of the clock, and only to a robot that was told to', async () => {
    const r = robot(s, 'pb-rain')
    await r.pair()
    await r.beat()
    expect((await s.api('/api/device/music/noise?kind=rain')).status).toBe(401)
    expect((await r.get('/api/device/music/noise?kind=cymbals')).status).toBe(404)
    // Nothing was started, so there is nothing to hear.
    expect((await r.get('/api/device/music/noise?kind=rain')).text).toBe('')
    expect((await s.api('/api/music/play', { body: { action: 'noise', noise: 'rain', seconds: 5, robotId: 'pb-rain' } })).status).toBe(200)
    const began = Date.now()
    const got = await fetch(`${s.url}/api/device/music/noise?kind=rain`, { headers: r.headers })
    const sound = new Uint8Array(await got.arrayBuffer())
    // About five seconds of it, which take about five seconds to arrive, and then it ends.
    expect(Date.now() - began).toBeGreaterThan(2500)
    expect(sound.length / 32000).toBeGreaterThan(3.5)
    expect(sound.length / 32000).toBeLessThan(8)
  })

  it('pairs a robot and hands it its settings on the first heartbeat', async () => {
    const pico = robot(s, 'pb-pico')
    expect((await pico.beat()).status).toBe(401)
    expect((await pico.hello()).json.status).toBe('pending')
    expect((await pico.beat()).status).toBe(403)
    await pico.pair()
    const beat = await pico.beat()
    expect(beat.status).toBe(200)
    expect(beat.json.config.version).toBeTypeOf('number')
    expect(beat.json.time).toHaveLength(7)
    // Nothing changed: the settings aren't sent again.
    expect((await pico.beat({ state: { mode: 'idle' }, configVersion: beat.json.config.version })).json.config).toBeUndefined()
  })

  it('refuses a wrong secret, and a hello that tries to take a paired robot\'s place', async () => {
    const pico = robot(s, 'pb-pico')
    await pico.beat()
    expect((await s.api('/api/device/heartbeat', { body: {}, headers: { 'x-robot-id': 'pb-pico', authorization: 'Bearer not-the-secret-at-all' } })).status).toBe(401)
    const thief = await s.api('/api/device/announce', { body: { id: 'pb-pico', secret: 'a-thief-with-another-secret' } })
    // It is told to wait for its code to be typed, like any newcomer, and the paired robot is untouched.
    expect(thief.status).toBe(200)
    expect(thief.json.status).toBe('pending')
    expect((await s.api('/api/discovery/pb-pico', { body: { code: thief.json.code === '0000' ? '1111' : '0000' } })).status).toBe(400)
    expect((await s.api('/api/device/heartbeat', { body: {}, headers: { 'x-robot-id': 'pb-pico', authorization: 'Bearer a-thief-with-another-secret' } })).status).toBe(401)
    expect((await pico.beat()).status).toBe(200)
  })

  it('gives firmware, sounds and music only to a paired robot', async () => {
    const pico = robot(s, 'pb-pico')
    for (const path of ['/api/device/firmware/main.py', '/api/device/audio/anything', '/api/device/music/radio?i=0', '/api/device/music/file?id=abc']) {
      expect([path, (await s.api(path)).status]).toEqual([path, 401])
    }
    const main = await pico.get('/api/device/firmware/main.py')
    expect(main.status).toBe(200)
    expect(main.text).toContain('import')
    // config.py holds the Wi-Fi password: never served, to anyone.
    expect((await pico.get('/api/device/firmware/config.py')).status).toBe(404)
    expect((await pico.get('/api/device/firmware/..%2f..%2fpackage.json')).status).toBe(404)
    expect((await pico.get('/api/device/audio/not-a-clip')).status).toBe(404)
  })

  it('keeps two robots apart: each gets only its own commands', async () => {
    const pico = robot(s, 'pb-pico')
    const bolt = robot(s, 'pb-bolt')
    await bolt.pair()
    await pico.beat()
    await bolt.beat()
    expect((await s.api('/api/robots/pb-bolt/commands', { body: { type: 'text', text: 'for bolt' } })).status).toBe(200)
    const forPico = (await pico.beat()).json.commands as { type: string; text?: string }[]
    expect(forPico.some((c) => c.text === 'for bolt')).toBe(false)
    const forBolt = (await bolt.beat()).json.commands as { id: number; type: string; text?: string }[]
    const mine = forBolt.find((c) => c.text === 'for bolt')!
    expect(mine).toBeDefined()
    // Pico can't mark Bolt's command as done.
    await pico.beat({ done: [{ id: mine.id, ok: false, error: 'meddling' }] })
    const history = (await s.api('/api/robots/pb-bolt/commands?limit=20')).json as { id: number; status: string }[]
    expect(history.find((c) => c.id === mine.id)!.status).toBe('sent')
  })

  it('turns away commands that aren\'t commands', async () => {
    for (const body of [{ type: 'explode' }, { type: 'read', name: '../../etc/passwd' }, { type: 'remove', name: 'main.py' }, { type: 'music', path: 'http://elsewhere.example/x' }, { type: 'update', files: ['../boot.py'], version: '1' }, 'nonsense', null]) {
      expect([JSON.stringify(body), (await s.api('/api/robots/pb-pico/commands', { body })).status]).toEqual([JSON.stringify(body), 400])
    }
    // Only its error logs can be deleted from the portal.
    await robot(s, 'pb-pico').beat()
    expect((await s.api('/api/robots/pb-pico/files', { body: { action: 'remove', name: 'config.py' } })).status).toBe(400)
    expect((await s.api('/api/robots/pb-pico/files', { body: { action: 'remove', name: 'error.log' } })).status).toBe(200)
  })

  it('survives nonsense on the wake word port', async () => {
    const send = (line: string) => new Promise<string>((done) => {
      const c = connect(s.wakePort, '127.0.0.1', () => c.write(line))
      let got = ''
      c.on('data', (d) => (got += d))
      c.on('close', () => done(got))
      c.on('error', () => done(got))
      setTimeout(() => c.destroy(), 1500)
    })
    for (const line of ['null\n', '[]\n', '{"id":{"a":1},"secret":5}\n', '{"id":"pb-pico","secret":"wrong"}\n', 'not json\n']) {
      const answer = await send(line)
      expect([line, answer]).toEqual([line, expect.stringContaining('"ok":false')])
    }
    expect((await s.api('/api/health')).status).toBe(200)
    expect(s.log()).not.toContain('uncaughtException')
  })
})

describe('requests that come from another website', () => {
  let s: TestServer
  beforeAll(async () => void (s = await startServer()))
  afterAll(() => s.stop())
  const host = () => new URL(s.url).host

  it('refuses a change another site asks the browser to make', async () => {
    const evil = { origin: 'http://evil.example' }
    expect((await s.api('/api/settings/ai', { method: 'PUT', body: { robotName: 'Hacked' }, headers: evil })).status).toBe(403)
    expect((await s.api('/api/auth/password', { method: 'PUT', body: { next: 'their-password' }, headers: evil })).status).toBe(403)
    expect((await s.api('/api/system/update', { method: 'POST', headers: evil })).status).toBe(403)
    expect((await s.api('/api/lists/todo', { body: { text: 'x' }, headers: { origin: 'null' } })).status).toBe(403)
    // A form on another site sends no JSON content type, and browsers still say where it came from.
    expect((await s.api('/api/lists/todo', { raw: '{"text":"sneaky"}', headers: { 'content-type': 'text/plain', 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
    expect((await s.api('/api/settings')).json.ai.robotName).not.toBe('Hacked')
    expect((await s.api('/api/auth')).json.passwordSet).toBe(false)
  })

  it('lets the portal itself, scripts and Home Assistant through', async () => {
    expect((await s.api('/api/lists/todo', { body: { text: 'from the portal' }, headers: { origin: `http://${host()}`, 'sec-fetch-site': 'same-origin' } })).status).toBe(200)
    expect((await s.api('/api/lists/todo', { body: { text: 'from a script' } })).status).toBe(200)
    // Behind a reverse proxy the browser's address is the forwarded host.
    expect((await s.api('/api/lists/todo', { body: { text: 'through a proxy' }, headers: { origin: 'https://pico.home.example', 'x-forwarded-host': 'pico.home.example' } })).status).toBe(200)
    expect((await s.api('/api/notify?text=hello')).status).toBe(200)
    // A proxy that changes the Host header on the way: over https the browser itself vouches for the page.
    expect((await s.api('/api/lists/todo', { body: { text: 'https, plain proxy' }, headers: { origin: 'https://pico.home.example', 'sec-fetch-site': 'same-origin' } })).status).toBe(200)
  })

  it('knows the addresses it was told it lives at', async () => {
    const named = await startServer({ PUBLIC_URL: 'https://pico.home.example', PICO_BOT_ALLOWED_ORIGINS: 'http://pico.lan:8095, https://other.example' })
    try {
      for (const origin of ['https://pico.home.example', 'http://pico.lan:8095', 'https://other.example']) {
        expect([origin, (await named.api('/api/lists/todo', { body: { text: 'x' }, headers: { origin } })).status]).toEqual([origin, 200])
      }
      expect((await named.api('/api/lists/todo', { body: { text: 'x' }, headers: { origin: 'https://evil.example' } })).status).toBe(403)
    } finally {
      await named.stop()
    }
  })

  it('does not let a picture or link on another site make the robot speak', async () => {
    expect((await s.api('/api/notify?text=boo', { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
    expect((await s.api('/api/notify?text=boo', { headers: { origin: 'http://evil.example' } })).status).toBe(403)
    expect((await s.api('/api/notify?text=boo', { headers: { referer: 'http://evil.example/page.html' } })).status).toBe(403)
    expect((await s.api('/api/notify?text=typed+in+the+address+bar', { headers: { 'sec-fetch-site': 'none' } })).status).toBe(200)
    expect((await s.api('/api/lists/todo', { body: { text: 'x' }, headers: { 'sec-fetch-site': 'same-site', origin: `http://${host().replace(/:\d+$/, ':3000')}` } })).status).toBe(403)
  })

  it('refuses a body far too big for what it is', async () => {
    const big = 'x'.repeat(3 * 1024 * 1024)
    expect((await s.api('/api/lists/todo', { body: { text: big } })).status).toBe(413)
    expect((await s.api('/api/device/announce', { body: { id: 'pb-big', secret: 'secret-secret-secret', capabilities: { big } } })).status).toBe(413)
    expect((await s.api('/api/health')).status).toBe(200)
  })

  it('answers bad input with a 4xx, not a crash', async () => {
    const tries: [string, { method?: string; body?: unknown; raw?: BodyInit; headers?: Record<string, string> }][] = [
      ['/api/reminders', { body: { kind: 'reminder', at: 'not a date' } }],
      ['/api/reminders', { body: null }],
      ['/api/reminders/abc', { method: 'PATCH', body: { text: 'x' } }],
      ['/api/robots/nobody', {}],
      ['/api/robots/nobody/commands', { body: { type: 'identify' } }],
      ['/api/settings/nope', { method: 'PUT', body: {} }],
      ['/api/settings/voice', { method: 'PUT', raw: 'not json', headers: { 'content-type': 'application/json' } }],
      ['/api/history?what=everything', { method: 'DELETE' }],
      ['/api/backup', { body: { app: 'nope' } }],
      ['/api/backup/file?name=../pico-bot.db', {}],
      ['/api/lists/nope', { body: { text: 'x' } }],
      ['/api/discovery/nobody', { body: { code: '12' } }],
      ['/api/speech/whisper', { method: 'POST' }],
      ['/api/calendar/events', { body: { title: 'x', start: 'never' } }],
      ['/api/firmware', { body: { board: 'nope' } }],
    ]
    for (const [path, init] of tries) {
      const r = await s.api(path, init)
      // 503 is the speech service being off in these tests: an honest answer, not a crash.
      expect([path, (r.status >= 400 && r.status < 500) || r.status === 503 ? 'refused' : r.status]).toEqual([path, 'refused'])
    }
    expect(s.log()).not.toContain('uncaughtException')
  })
})

describe('the portal password', () => {
  let s: TestServer
  let cookie = ''
  beforeAll(async () => void (s = await startServer()))
  afterAll(() => s.stop())

  it('is off until one is set, and then every page of the API asks for it', async () => {
    expect((await s.api('/api/settings')).status).toBe(200)
    expect((await s.api('/api/auth/password', { method: 'PUT', body: { next: 'short' } })).status).toBe(400)
    const set = await s.api('/api/auth/password', { method: 'PUT', body: { next: 'correct horse' } })
    expect(set.status).toBe(200)
    cookie = cookieOf(set.headers)
    expect(cookie).toMatch(/^picobot=[0-9a-f]{48}$/)
    expect(set.headers.get('set-cookie')).toMatch(/HttpOnly/i)

    for (const path of ['/api/settings', '/api/robots', '/api/backup', '/api/backup/list', '/api/diagnostics', '/api/diagnostics/bundle', '/api/today', '/api/stats', '/api/updates', '/api/checkup', '/api/personalities', '/api/calendar/feed.ics', '/api/presence', '/api/notify?text=hi', '/api/firmware/program', '/api/weather']) {
      expect([path, (await s.api(path)).status]).toEqual([path, 401])
    }
    expect((await s.api('/api/settings/ai', { method: 'PUT', body: { robotName: 'x' } })).status).toBe(401)
    expect((await s.api('/api/backup', { body: { app: 'pico-bot', tables: { settings: [] } } })).status).toBe(401)
    expect((await s.api('/api/settings', { headers: { cookie } })).status).toBe(200)
    // The health check and the sign-in page stay reachable, and say nothing they shouldn't.
    expect((await s.api('/api/health')).status).toBe(200)
    expect((await s.api('/api/auth')).json).toEqual({ passwordSet: true, signedIn: false, notifyKey: null, guest: null })
  })

  it('can\'t be walked around with a clever address', async () => {
    for (const path of ['/api/settings/', '/api/settings?x=/api/device/', '/api/auth/../settings', '/api/device/../settings', '/api/health/../settings', '/api/authsettings', '/api/settings#/api/auth/', '/api/settings;/api/auth/', '/api//settings', '/api/./settings']) {
      const r = await fetch(new Request(`${s.url}${path}`))
      const body = await r.text()
      // Either turned away, or not the API at all (the portal's own page): never the settings.
      expect([path, body.includes('"anthropicKey"')]).toEqual([path, false])
      expect([path, r.status === 200 && body.trim().startsWith('{')]).toEqual([path, false])
    }
    // A made-up or stolen-looking cookie is not a sign-in.
    expect((await s.api('/api/settings', { headers: { cookie: 'picobot=' + '0'.repeat(48) } })).status).toBe(401)
    expect((await s.api('/api/settings', { headers: { cookie: 'picobot=__proto__' } })).status).toBe(401)
    expect((await s.api('/api/settings', { headers: { cookie: 'picobot=constructor' } })).status).toBe(401)
  })

  it('still lets robots in with their own secret, and only that far', async () => {
    const pico = robot(s, 'pb-pico', { cookie })
    await pico.pair()
    expect((await pico.beat()).status).toBe(200)
    // A robot's secret is not a portal sign-in.
    expect((await s.api('/api/settings', { headers: pico.headers })).status).toBe(401)
  })

  it('takes the key from the System page for other systems, on their three addresses only', async () => {
    const key = (await s.api('/api/auth', { headers: { cookie } })).json.notifyKey as string
    expect(key).toMatch(/^[0-9a-f]{24}$/)
    expect((await s.api(`/api/notify?text=hi&key=${key}`)).status).toBe(200)
    expect((await s.api('/api/presence', { headers: { 'x-pico-key': key } })).status).toBe(200)
    expect((await s.api('/api/calendar/feed.ics', { headers: { authorization: `Bearer ${key}` } })).status).toBe(200)
    expect((await s.api(`/api/notify?text=hi&key=${key.slice(0, -1)}${key.endsWith('0') ? '1' : '0'}`)).status).toBe(401)
    expect((await s.api(`/api/settings?key=${key}`)).status).toBe(401)
    expect((await s.api(`/api/backup?key=${key}`)).status).toBe(401)
  })

  it('lets a button on a phone\'s notification through with its ticket, and nothing else', async () => {
    expect((await s.api('/api/phone')).status).toBe(401)
    expect((await s.api('/api/phone/test', { body: {} })).status).toBe(401)
    expect((await s.api('/api/phone/do/made-up', { method: 'POST' })).status).toBe(410)
    expect((await s.api('/api/today', { headers: { 'x-pico-inside': 'guess' } })).status).toBe(401)
    // The phone's side of it: an ntfy server that writes down what it is sent.
    const got: { actions: { url: string }[] }[] = []
    const ntfy = createServer((req, res) => {
      let text = ''
      req.on('data', (d) => (text += d)).on('end', () => {
        got.push(JSON.parse(text))
        res.end('{}')
      })
    })
    await new Promise<void>((r) => ntfy.listen(0, '127.0.0.1', r))
    try {
      const at = `http://127.0.0.1:${(ntfy.address() as { port: number }).port}`
      await s.api('/api/phone/ntfy', { method: 'PUT', body: { on: true, server: at, address: 'http://portal.test' }, headers: { cookie } })
      await s.api('/api/settings/phone', { method: 'PUT', body: { when: 'always' }, headers: { cookie } })
      const made = await s.api('/api/reminders', { body: { text: 'tea', at: new Date(Date.now() + 500).toISOString() }, headers: { cookie } })
      expect(made.status).toBe(200)
      for (let i = 0; i < 80 && !got.length; i++) await new Promise((r) => setTimeout(r, 100))
      const path = new URL(got[0]!.actions[0]!.url).pathname
      expect((await s.api(path, { method: 'POST' })).status).toBe(200)
      expect((await s.api(path, { method: 'POST' })).status).toBe(410)
      const again = (await s.api('/api/today', { headers: { cookie } })).json.reminders.find((r: { text: string }) => r.text === 'tea')
      expect(Date.parse(again.dueAt)).toBeGreaterThan(Date.now() + 60_000)
    } finally {
      ntfy.close()
    }
  })

  it('needs the current password to change or remove it', async () => {
    expect((await s.api('/api/auth/password', { method: 'PUT', body: { next: '' } })).status).toBe(403)
    expect((await s.api('/api/auth/password', { method: 'PUT', body: { current: 'wrong', next: 'another one' }, headers: { cookie } })).status).toBe(403)
    const changed = await s.api('/api/auth/password', { method: 'PUT', body: { current: 'correct horse', next: 'battery staple' }, headers: { cookie } })
    expect(changed.status).toBe(200)
    // Everyone else is signed out by the change.
    expect((await s.api('/api/settings', { headers: { cookie } })).status).toBe(401)
    cookie = cookieOf(changed.headers)
    expect((await s.api('/api/settings', { headers: { cookie } })).status).toBe(200)
  })

  it('signs out, and keeps the password out of backups and the diagnostics file', async () => {
    const backup = await s.api('/api/backup', { headers: { cookie } })
    expect(backup.status).toBe(200)
    expect(backup.text).not.toContain('portal-')
    expect(backup.text).not.toContain(cookie.split('=')[1])
    const bundle = await s.api('/api/diagnostics/bundle', { headers: { cookie } })
    expect(bundle.text).not.toContain('portal-')
    expect(bundle.text).not.toContain('secret-of-pb-pico')
    const out = await s.api('/api/auth/logout', { method: 'POST', headers: { cookie } })
    expect(out.status).toBe(200)
    expect((await s.api('/api/settings', { headers: { cookie } })).status).toBe(401)
  })

  it('locks the door for a while after a run of wrong guesses', async () => {
    const right = await s.api('/api/auth/login', { body: { password: 'battery staple' } })
    expect(right.status).toBe(200)
    for (let i = 0; i < 8; i++) expect((await s.api('/api/auth/login', { body: { password: `guess ${i}` } })).status).toBe(403)
    expect((await s.api('/api/auth/login', { body: { password: 'battery staple' } })).status).toBe(429)
  })

  it('is cleared by the reset file the server\'s own command leaves', async () => {
    writeFileSync(join(s.dataDir, 'reset-password'), '')
    expect((await s.api('/api/settings')).status).toBe(200)
    expect(existsSync(join(s.dataDir, 'reset-password'))).toBe(false)
    expect((await s.api('/api/auth')).json.passwordSet).toBe(false)
  })
})

describe('a robot that is not paired yet', () => {
  let s: TestServer
  beforeAll(async () => void (s = await startServer()))
  afterAll(() => s.stop())

  it('is not sent anything: no commands, updates, file reads or focus sessions', async () => {
    const stranger = robot(s, 'pb-stranger')
    await stranger.hello()
    for (const [path, body] of [['commands', { type: 'identify' }], ['update', undefined], ['files', { action: 'list' }], ['stop', undefined], ['focus', { action: 'start' }], ['try', { what: 'briefing' }], ['tell', { text: 'hello' }], ['parts', { presence_pin: 1, enc_clk: -1, enc_dt: -1, enc_sw: -1 }]] as const) {
      const r = await s.api(`/api/robots/pb-stranger/${path}`, { method: 'POST', body })
      expect([path, r.status]).toEqual([path, 400])
    }
    await stranger.pair()
    const first = (await stranger.beat()).json.commands as { type: string }[]
    // Only the hello it gets for being paired.
    expect(first.map((c) => c.type).sort()).toEqual(['expression', 'gesture'])
  })
})
