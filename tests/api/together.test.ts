// Newer features against older ones, on the built server: the portal's password and its secure address.
import { readFileSync } from 'node:fs'
import { request } from 'node:https'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { TestServer } from './server'
import { startServer } from './server'

// A port that is free now and stays free until it is opened, which is minutes later: not one from
// the range the system hands out for outgoing connections, where any of the tests running next to
// this one can be given it in the meantime.
const freePort = (): Promise<number> => new Promise((done) => {
  const port = 20000 + Math.floor(Math.random() * 10000)
  const probe = createServer()
  probe.once('error', () => done(freePort()))
  probe.listen(port, '127.0.0.1', () => probe.close(() => done(port)))
})
})

let s: TestServer
let securePort = 0

beforeAll(async () => {
  securePort = await freePort()
  s = await startServer({ SECURE_PORT: String(securePort), SECURE_HOST: '127.0.0.1' })
})
afterAll(() => s?.stop())

/** A request to the portal's secure address (https, the server's own certificate). */
function secure(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  return new Promise<{ status: number; text: string; cookies: string[] }>((done, fail) => {
    const ca = readFileSync(join(s.dataDir, 'door-cert.pem'))
    const data = init.body === undefined ? '' : JSON.stringify(init.body)
    const req = request({
      host: '127.0.0.1', port: securePort, path, ca, servername: 'pico-bot', agent: false, method: init.method ?? (data ? 'POST' : 'GET'),
      headers: { ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
    }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d))
      res.on('end', () => done({ status: res.statusCode ?? 0, text, cookies: res.headers['set-cookie'] ?? [] }))
    })
    req.on('error', fail)
    req.end(data)
  })
}

describe('the portal\'s password and its secure address', () => {
  it('signs in at both addresses without one sign-in shutting the other out', async () => {
    expect((await s.api('/api/virtual/secure', { method: 'PUT', body: { on: true } })).json).toMatchObject({ open: true })
    const set = await s.api('/api/auth/password', { method: 'PUT', body: { next: 'open sesame' } })
    expect(set.status).toBe(200)
    const plain = set.headers.getSetCookie().find((c) => /^picobot[^=]*=[0-9a-f]/.test(c))!
    const plainName = plain.split('=')[0]!
    expect(plain).not.toMatch(/;\s*secure/i)

    // Signing in at the https address: a cookie of its own, marked secure. A browser keeps one jar
    // for both addresses and won't let the plain page replace a secure cookie of the same name,
    // which used to mean: no way back in at the plain address.
    const signIn = await secure('/api/auth/login', { body: { password: 'open sesame' } })
    expect(signIn.status).toBe(200)
    const safe = signIn.cookies.find((c) => /^picobot[^=]*=[0-9a-f]/.test(c))!
    expect(safe).toMatch(/;\s*secure/i)
    const safeName = safe.split('=')[0]!
    expect(safeName).not.toBe(plainName)

    // Each lets its own address in.
    const plainCookie = plain.split(';')[0]!
    const safeCookie = safe.split(';')[0]!
    expect((await s.api('/api/robots', { headers: { cookie: plainCookie } })).status).toBe(200)
    expect((await secure('/api/robots', { cookie: safeCookie })).status).toBe(200)
    expect((await s.api('/api/robots')).status).toBe(401)
    expect((await secure('/api/robots')).status).toBe(401)

    // Signing out at the secure address ends that sign-in, and leaves the other.
    const out = await secure('/api/auth/logout', { method: 'POST', cookie: safeCookie })
    expect(out.status).toBe(200)
    expect((await secure('/api/robots', { cookie: safeCookie })).status).toBe(401)
    expect((await s.api('/api/robots', { headers: { cookie: plainCookie } })).status).toBe(200)

    await s.api('/api/auth/password', { method: 'PUT', body: { current: 'open sesame', next: '' }, headers: { cookie: plainCookie } })
    expect((await s.api('/api/robots')).status).toBe(200)
  })
})
