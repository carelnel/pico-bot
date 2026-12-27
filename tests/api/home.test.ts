// Home Assistant on the built server: connecting, and an address that can't be swapped under a saved token.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FakeHome } from '../server/fake-home'
import { fakeHome } from '../server/fake-home'
import { startServer } from './server'
import type { TestServer } from './server'

describe('Home Assistant', () => {
  let s: TestServer
  let house: FakeHome
  beforeAll(async () => {
    house = await fakeHome()
    s = await startServer()
  })
  afterAll(async () => {
    house.close()
    await s.stop()
  })

  it('says what is wrong with an address or a token', async () => {
    expect((await s.api('/api/home')).json).toMatchObject({ connected: false, devices: [] })
    expect((await s.api('/api/home/connect', { body: { url: '', token: 'x' } })).status).toBe(400)
    const wrong = await s.api('/api/home/connect', { body: { url: house.url, token: 'wrong' } })
    expect(wrong.status).toBe(400)
    expect(wrong.json.statusMessage).toMatch(/token/)
    expect((await s.api('/api/home/connect', { body: { url: 'http://127.0.0.1:1', token: 'x' } })).status).toBe(502)
  })
  it('connects, looks again and disconnects, without ever showing the token', async () => {
    const r = await s.api('/api/home/connect', { body: { url: house.url, token: house.token } })
    expect(r.json).toMatchObject({ connected: true, name: 'Test house' })
    expect((await s.api('/api/home/refresh', { method: 'POST' })).json.devices.length).toBeGreaterThan(10)
    // The settings route changes what may be used, not where the token goes.
    const saved = await s.api('/api/settings/home', { method: 'PUT', body: { url: 'http://127.0.0.1:9', token: 'other', devices: { 'lock.front': true } } })
    expect(saved.json.home).toMatchObject({ url: house.url, token: '', devices: { 'lock.front': true } })
    expect((await s.api('/api/home')).json.devices.find((d: { id: string }) => d.id === 'lock.front').on).toBe(true)
    for (const path of ['/api/home', '/api/settings']) expect(JSON.stringify((await s.api(path)).json)).not.toContain(house.token)
    expect((await s.api('/api/home', { method: 'DELETE' })).json).toMatchObject({ connected: false, url: '' })
  })
})
