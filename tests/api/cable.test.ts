import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { pretendImage } from '../cable/ports'
import { robot, startServer } from './server'
import type { TestServer } from './server'

describe('setting up a board from the browser, and the microphone helper', () => {
  let s: TestServer
  const image = pretendImage()
  // In the place of micropython.org.
  let asked = 0
  let body: Uint8Array = image
  const site = createServer((_, res) => {
    asked++
    res.end(body)
  })
  beforeAll(async () => {
    await new Promise<void>((done) => site.listen(0, '127.0.0.1', done))
    s = await startServer({ MICROPYTHON_URL: `http://127.0.0.1:${(site.address() as AddressInfo).port}` })
  })
  afterAll(async () => {
    await s.stop()
    site.close()
  })

  it('hands out MicroPython, fetched once and only when it is the real thing', async () => {
    body = new TextEncoder().encode('<html>Sorry, moved</html>')
    const wrong = await s.api('/api/firmware/micropython')
    expect(wrong.status).toBe(502)
    expect(wrong.json.statusMessage).toMatch(/download the file yourself/)
    body = image
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${s.url}/api/firmware/micropython`)
      expect(r.status).toBe(200)
      expect(Buffer.compare(Buffer.from(await r.arrayBuffer()), Buffer.from(image))).toBe(0)
    }
    expect(asked).toBe(2)
  })

  it('gives the program as text, without a config.py', async () => {
    const { files, version } = (await s.api('/api/firmware/program?format=files')).json as { files: { name: string; content: string }[]; version: string }
    expect(version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(files.map((f) => f.name)).toContain('main.py')
    expect(files.map((f) => f.name)).not.toContain('config.py')
    // The names the page accepts.
    for (const f of files) expect(f.name).toMatch(/^[a-z0-9_]+\.py$/)
  })

  it('shows the level while a robot listens, and says what to change', async () => {
    const r = robot(s, 'mic-1')
    await r.hello({ capabilities: { audio: 'i2s', micCheck: true } })
    await r.pair()
    await r.hello({ capabilities: { audio: 'i2s', micCheck: true } })
    await r.beat()
    const sound = Buffer.alloc(64_000)
    // A faint voice with pauses, and a little noise.
    for (let i = 0; i < 32_000; i++) sound.writeInt16LE(Math.round((Math.floor(i / 5000) % 2 ? 0 : Math.sin(i / 9) * 900) + (i % 7) - 3), i * 2)
    const send = (bytes: Buffer = sound) => s.api('/api/device/mic', { method: 'POST', raw: new Uint8Array(bytes), headers: { ...r.headers, 'x-mic-shift': '14', 'content-type': 'application/octet-stream' } })
    // Nobody asked: a robot can't push recordings here.
    expect((await send()).status).toBe(409)
    const started = await s.api('/api/robots/mic-1/mic', { body: { seconds: 2 } })
    expect(started.json).toMatchObject({ state: 'waiting', seconds: 2 })
    const beat = await r.beat()
    expect(beat.json.commands).toMatchObject([{ type: 'mic_check', seconds: 2 }])
    expect((await send()).status).toBe(200)
    const { check } = (await s.api('/api/robots/mic-1/mic')).json
    expect(check).toMatchObject({ state: 'done', shift: 14, clip: true, report: { verdict: 'quiet' } })
    expect(check.levels).toHaveLength(31)
    expect(check.report.shift).toBeLessThan(12)
    expect((await send()).status).toBe(409)

    const wav = await fetch(`${s.url}/api/robots/mic-1/mic/clip`)
    expect(wav.headers.get('content-type')).toBe('audio/wav')
    expect((await wav.arrayBuffer()).byteLength).toBe(64_044)
    expect((await s.api('/api/robots/mic-1/mic/play', { method: 'POST' })).status).toBe(200)
    expect((await r.beat()).json.commands).toMatchObject([{ type: 'music', path: '/api/device/music/clip' }])
    expect((await r.get('/api/device/music/clip')).status).toBe(200)
    expect((await s.api('/api/device/music/clip')).status).toBe(401)

    // The setting reaches the robot, and only this one.
    await s.api('/api/settings/voice?robot=mic-1', { method: 'PUT', body: { micShift: check.report.shift } })
    expect((await r.beat({ state: {}, configVersion: 1 })).json.config.voice.micShift).toBe(check.report.shift)
    expect((await s.api('/api/settings')).json.voice.micShift).toBeNull()
  })

  it('says why it can\'t listen', async () => {
    const old = robot(s, 'mic-old')
    await old.pair()
    await old.beat()
    expect((await s.api('/api/robots/mic-old/mic', { body: {} })).json.statusMessage).toMatch(/newest update/)
    const off = robot(s, 'mic-1')
    await s.api('/api/robots/mic-1/mic', { body: { seconds: 3 } })
    const { commands } = (await off.beat()).json
    await off.beat({ state: {}, done: [{ id: commands[0].id, ok: false, error: 'busy' }] })
    expect((await s.api('/api/robots/mic-1/mic')).json.check).toMatchObject({ state: 'failed', problem: expect.stringMatching(/busy talking/) })
    expect((await s.api('/api/robots/mic-1/mic', { body: { seconds: 500 } })).status).toBe(400)
  })
})
