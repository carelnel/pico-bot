import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { robot, startServer } from './server'
import type { TestServer } from './server'

describe('which parts are connected', () => {
  let s: TestServer
  beforeAll(async () => void (s = await startServer()))
  afterAll(() => s.stop())

  it('keeps what the robot found and what a person saw, and switches a part on', async () => {
    const r = robot(s, 'parts-1')
    const capabilities = { audio: false, findParts: 1 }
    await r.hello({ capabilities })
    await r.pair()
    await r.hello({ capabilities })
    await r.beat()
    const at = '/api/robots/parts-1'
    expect((await s.api(`${at}/connected`)).json).toEqual({ found: null, look: null })
    expect((await s.api(`${at}/connected`, { body: { part: 'chest', works: true } })).status).toBe(409)
    expect((await s.api(`${at}/commands`, { body: { type: 'find_parts' } })).status).toBe(200)
    expect((await r.beat()).json.commands).toMatchObject([{ type: 'find_parts' }])
    const send = (parts: unknown) => s.api('/api/device/report', { headers: r.headers, body: { kind: 'parts', parts, pins: { amp_din: 5 } } })
    expect((await send([['tail', 'found', '']])).status).toBe(400)
    const rows = [['chest', 'ask', ''], ['arms', 'ask', ''], ['speaker', 'missing', 'Not heard.']]
    expect((await send(rows)).status).toBe(200)
    await s.api(`${at}/connected`, { body: { part: 'chest', works: true } })
    await s.api(`${at}/connected`, { body: { part: 'arms', works: false } })
    expect((await s.api(`${at}/connected`)).json).toMatchObject({ look: { type: 'find_parts' }, found: { pins: { amp_din: 5 }, seen: { chest: { works: true }, arms: { works: false } }, parts: [{ part: 'chest' }, { part: 'arms' }, { part: 'speaker', state: 'missing', detail: 'Not heard.' }] } })
    // Looked again: lights that were seen working stay so, arms that did nothing are asked about again.
    await send(rows)
    expect(Object.keys((await s.api(`${at}/connected`)).json.found.seen)).toEqual(['chest'])

    expect((await s.api(`${at}/switch`, { body: {} })).status).toBe(400)
    expect((await s.api(`${at}/switch`, { body: { audio: true } })).status).toBe(200)
    expect((await r.beat()).json.commands).toMatchObject([{ type: 'parts', audio: true }])
    // An older robot would not know what to do with it.
    await r.hello({ capabilities: { audio: false } })
    expect((await s.api(`${at}/switch`, { body: { audio: true } })).status).toBe(409)
  })
})
