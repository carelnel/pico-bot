// Guest links on the built server: what a link opens, what it doesn't, and what a guest never gets to see.
import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { robot, startServer } from './server'
import type { TestServer } from './server'

const cookieOf = (headers: Headers) => (headers.get('set-cookie') ?? '').split(';')[0] ?? ''

/** Every route of the portal's API, as method and path. */
function routes(): [string, string][] {
  const root = join(__dirname, '../../server/api')
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)]))
  return files(root).map((file) => {
    const [, path, method] = /^(.*?)(?:\.(get|post|put|patch|delete))?\.ts$/.exec(relative(root, file))!
    return [(method ?? 'get').toUpperCase(), `/api/${path!.replace(/\/index$/, '').replace(/\[(?:\.\.\.)?\w+\]/g, 'pb-pico')}`]
  })
}

describe('guest links', () => {
  let s: TestServer
  let owner = ''
  let guest = ''
  let link: { id: string; token: string }
  const as = (cookie: string) => (path: string, init: Parameters<TestServer['api']>[1] = {}) => s.api(path, { ...init, headers: { cookie, ...init.headers } })
  const mine: TestServer['api'] = (path, init) => as(owner)(path, init)
  const theirs: TestServer['api'] = (path, init) => as(guest)(path, init)
  const open = async (token: string) => cookieOf((await s.api('/api/auth/guest', { body: { token } })).headers)
  const tell = async (text: string, by = theirs) => (await by('/api/robots/pb-pico/tell', { body: { text } })).json

  beforeAll(async () => {
    s = await startServer()
    for (const id of ['pb-pico', 'pb-bolt']) {
      const r = robot(s, id)
      await r.pair()
      await r.beat()
    }
    await s.api('/api/settings/ai', { method: 'PUT', body: { ownerName: 'Robin' } })
    await s.api('/api/lists/shopping', { body: { text: 'surprise cake' } })
    await s.api('/api/memories', { body: { text: 'the spare key is under the blue pot' } })
    await s.api('/api/reminders', { body: { text: 'call the dentist', at: new Date(Date.now() + 86400_000).toISOString() } })
  })
  afterAll(() => s.stop())

  it('needs a portal password first', async () => {
    const early = await s.api('/api/guests', { body: { name: 'Housemate', days: 7 } })
    expect(early.status).toBe(409)
    expect(early.json.statusMessage).toMatch(/password first/)
    owner = cookieOf((await s.api('/api/auth/password', { method: 'PUT', body: { next: 'correct horse' } })).headers)
    const made = await mine('/api/guests', { body: { name: 'Housemate', robots: ['pb-pico'], days: 7 } })
    expect(made.status).toBe(200)
    link = made.json
    expect(link.token.length).toBeGreaterThan(30)
    expect((await mine('/api/guests', { body: { name: 'x', days: 3 } })).status).toBe(400)
  })

  it('swaps the secret in the link for a cookie, and refuses any other', async () => {
    const bad = await s.api('/api/auth/guest', { body: { token: 'made-up' } })
    expect([bad.status, bad.headers.get('set-cookie')]).toEqual([403, null])
    guest = await open(link.token)
    expect(guest).toMatch(/^picobot_guest=/)
    const who = (await theirs('/api/auth')).json
    expect(who).toMatchObject({ passwordSet: true, signedIn: false, notifyKey: null, guest: { name: 'Housemate' } })
  })

  it('opens what Remote needs and no other route there is', async () => {
    const opened: string[] = []
    for (const [method, path] of routes()) {
      // (A button on a phone's notification carries a ticket of its own, for one thing, once.)
      if (path.startsWith('/api/device/') || path.startsWith('/api/auth') || path.startsWith('/api/phone/do/') || path === '/api/health') continue
      const r = await theirs(path, method === 'GET' ? {} : { method, body: {} })
      if (r.status !== 403) opened.push(`${method} ${path}`)
      expect([path, r.status]).not.toEqual([path, 401])
    }
    expect(opened.sort()).toEqual(['GET /api/robots', 'GET /api/settings', 'GET /api/today', 'GET /api/weather', 'POST /api/robots/pb-pico/commands', 'POST /api/robots/pb-pico/heard', 'POST /api/robots/pb-pico/listen', 'POST /api/robots/pb-pico/stop', 'POST /api/robots/pb-pico/tell'])
    // Not by spelling it another way either, and not the portal's own password.
    for (const path of ['/api/robots/../backup', '/api//backup', '/api/backup?x=/api/robots', '/api/robots/pb-pico/commands/../../../backup']) expect([401, 403, 404]).toContain((await theirs(path)).status)
    expect((await theirs('/api/auth/password', { method: 'PUT', body: { next: 'taken over' } })).status).toBe(403)
    expect((await theirs('/api/robots/pb-bolt/tell', { body: { text: 'hello' } })).status).toBe(403)
  })

  it('shows only the robots of the link, and nothing of the owner', async () => {
    const robots = await theirs('/api/robots')
    expect(robots.json.map((r: { id: string }) => r.id)).toEqual(['pb-pico'])
    const settings = await theirs('/api/settings')
    const today = await theirs('/api/today')
    expect(Object.keys(settings.json.robots)).toEqual(['pb-pico'])
    for (const { text } of [robots, settings, today]) expect(text).not.toMatch(/Robin|surprise cake|blue pot|dentist|pb-bolt|secret-of/)
    // (The owner does see all of it.)
    expect((await mine('/api/today')).text).toMatch(/surprise cake/)
  })

  it('takes a look and a sentence, but no command that changes the robot itself', async () => {
    const send = (body: unknown) => theirs('/api/robots/pb-pico/commands', { body })
    expect((await send({ type: 'expression', name: 'happy' })).status).toBe(200)
    expect((await send({ type: 'say', text: 'Hello there' })).status).toBe(200)
    expect((await send({ type: 'reboot' })).status).toBe(403)
    expect((await send({ type: 'wifi_auto' })).status).toBe(403)
    // Nor one that lets them listen in on the room.
    expect((await send({ type: 'mic_check', seconds: 5 })).status).toBe(403)
  })

  it('answers a guest, and keeps the owner\'s things to itself', async () => {
    const time = await tell('what time is it')
    expect(time.say).toBeTruthy()
    expect(time.say).not.toBe((await tell('what is on my shopping list')).say)
    for (const ask of ['what is on my shopping list', 'what do you remember', 'what reminders do I have']) {
      expect((await tell(ask, mine)).say).toMatch(/cake|blue pot|dentist/)
      expect([ask, (await tell(ask)).say]).not.toEqual([ask, expect.stringMatching(/cake|blue pot|dentist/)])
    }
    // Nor its habits, its address or its look: those are the owner's too.
    for (const ask of ['what are my habits', 'where is your portal', 'what is your ip address', 'what is on in august', 'switch to your evening look', 'use your normal eyes', 'update all robots', 'which lists do I have']) expect([ask, (await tell(ask)).chest]).toEqual([ask, 'mute'])
    // Nor what the owner was told a moment ago.
    await tell('what is on my shopping list', mine)
    expect((await tell('say that again')).say).not.toMatch(/cake/)
    await tell('add beer to the shopping list')
    await tell('remember that the door is open')
    const day = (await mine('/api/today')).text
    expect(day).not.toMatch(/beer|door is open/)
  })

  it('lets a trusted guest ask about the day', async () => {
    const made = (await mine('/api/guests', { body: { name: 'Partner', day: true, days: 0 } })).json
    const partner = as(await open(made.token))
    expect((await partner('/api/robots/pb-bolt/tell', { body: { text: 'what is on my shopping list' } })).json.say).toMatch(/cake/)
    expect((await partner('/api/today')).text).not.toMatch(/cake/)
    expect(made.until).toBe('')
  })

  it('stops at once when the link is removed, and never travels in a backup', async () => {
    expect((await mine('/api/backup')).text).not.toContain(link.token)
    expect((await mine(`/api/guests/${link.id}`, { method: 'DELETE' })).status).toBe(200)
    expect((await theirs('/api/robots')).status).toBe(401)
    expect((await s.api('/api/auth/guest', { body: { token: link.token } })).status).toBe(403)
    expect((await mine('/api/guests')).json.map((g: { name: string }) => g.name)).toEqual(['Partner'])
  })
})
