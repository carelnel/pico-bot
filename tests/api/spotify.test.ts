import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { robot, startServer } from './server'
import type { TestServer } from './server'

// Spotify on the robot's own speaker, from the portal's button to the sound the robot gets: the built
// server and a real PulseAudio, with a stand-in for Spotify's player (tests/spotify) and for the phone.

const canRun = spawnSync('pacat', ['--version']).status === 0 && spawnSync('pulseaudio', ['--version']).status === 0
// (On a machine without PulseAudio there is nothing to test; CI has it.)
if (process.env.CI && !canRun) throw new Error('CI should have PulseAudio')

const RATE = 16000
/** How strong one pitch is in 16-bit sound (Goertzel), 0 to about 1. */
function tone(pcm: Buffer, hz: number): number {
  const n = Math.floor(pcm.length / 2)
  const k = 2 * Math.cos((2 * Math.PI * hz) / RATE)
  let [a, b] = [0, 0]
  for (let i = 0; i < n; i++) [a, b] = [pcm.readInt16LE(i * 2) / 32768 + k * a - b, a]
  return (2 * Math.sqrt(a * a + b * b - k * a * b)) / n
}

describe.skipIf(!canRun)('Spotify on the robot\'s own speaker', () => {
  let s: TestServer
  let pico: ReturnType<typeof robot>
  let phone: WebSocket
  let downloads = 0
  const spotify = createServer((_, res) => {
    downloads += 1
    res.end(archive)
  })
  let archive: Buffer

  const speaker = async () => (await s.api('/api/music')).json.speaker
  const until = async <T>(look: () => Promise<T | false | undefined | null>, what: string, ms = 15_000): Promise<T> => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) {
      const got = await look()
      if (got) return got
    }
    throw new Error(`Waited in vain for ${what}. It says: ${JSON.stringify(await speaker())}\n${s.log().slice(-1500)}`)
  }
  let mode = 'idle'
  let music = false
  const beat = async (events: { type: string }[] = []) => (await pico.beat({ state: { mode, music, uptime: 10 }, events })).json.commands as { type: string; path?: string; title?: string }[]
  const told = (type: string) => until(async () => (await beat()).find((c) => c.type === type), `the robot to be told "${type}"`)
  const dial = async () => {
    const port = await until(async () => existsSync(join(s.dataDir, 'spotify/data/ws.port')) && readFileSync(join(s.dataDir, 'spotify/data/ws.port'), 'utf8'), 'the player to come up')
    phone = new WebSocket(`ws://127.0.0.1:${port}`)
    await new Promise((r) => (phone.onopen = r))
  }
  const tap = (what: Record<string, unknown>) => phone.send(JSON.stringify(what))
  /** What the robot hears in `ms`, and how long after asking the first sound came. */
  async function listen(ms: number, during?: () => void) {
    const stop = new AbortController()
    const r = await fetch(`${s.url}/api/device/music/spotify`, { headers: pico.headers, signal: stop.signal })
    expect(r.status).toBe(200)
    const parts: Buffer[] = []
    const began = Date.now()
    if (during) setTimeout(during, ms / 2)
    setTimeout(() => stop.abort(), ms)
    try {
      for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) parts.push(Buffer.from(part))
    } catch { /* hung up */ }
    return { pcm: Buffer.concat(parts), took: Date.now() - began }
  }

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pico-bot-soloist-'))
    mkdirSync(join(dir, 'soloist-9'))
    writeFileSync(join(dir, 'soloist-9/soloist'), `#!/bin/sh\nexec "${process.execPath}" "${resolve(__dirname, '../spotify/soloist-standin.mjs')}" "$@"\n`)
    writeFileSync(join(dir, 'soloist-9/CHANGELOG.md'), 'news')
    execFileSync('tar', ['-czf', join(dir, 'a.tar.gz'), '-C', dir, 'soloist-9'])
    archive = readFileSync(join(dir, 'a.tar.gz'))
    await new Promise<void>((r) => spotify.listen(0, '127.0.0.1', r))
    s = await startServer({ PICO_BOT_SOLOIST_URL: `http://127.0.0.1:${(spotify.address() as AddressInfo).port}/soloist.tar.gz` })
    pico = robot(s, 'pb-dj')
    await pico.pair()
    await beat()
  })
  afterAll(async () => {
    phone?.close()
    await s.api('/api/music/speaker', { body: { action: 'forget' } })
    await s.stop()
    spotify.close()
  })

  it('is off, fetches nothing and runs nothing until somebody asks for it', async () => {
    expect(await speaker()).toMatchObject({ state: 'off', on: false, hasKey: false, packages: true })
    expect(downloads).toBe(0)
    expect(existsSync(join(s.dataDir, 'spotify'))).toBe(false)
    expect((await pico.get('/api/device/music/spotify')).status).toBe(404)
    expect((await s.api('/api/music/speaker', { body: { action: 'on', robotId: 'pb-dj' } })).status).toBe(409)
    expect((await s.api('/api/music/speaker', { body: { action: 'on', robotId: 'pb-dj', key: 'wrong-key-000' } })).json.statusMessage).toMatch(/didn't accept that key/)
    expect((await speaker()).on).toBe(false)
  })

  it('says so when Spotify turns the key down, which only shows once somebody picks the robot', async () => {
    expect((await s.api('/api/music/speaker', { body: { action: 'on', robotId: 'pb-dj', key: 'refused-key-000' } })).status).toBe(200)
    await until(async () => (await speaker()).state === 'waiting', 'it to wait for a phone')
    await dial()
    tap({ type: 'phone', do: 'pick' })
    await until(async () => /Check that the key is right/.test((await speaker()).problem ?? ''), 'it to say the key is wrong')
    expect((await speaker()).state).toBe('waiting')
    phone.close()
  }, 40_000)

  it('starts with a key, which is shown nowhere, and waits to be picked in the Spotify app', async () => {
    const r = await s.api('/api/music/speaker', { body: { action: 'on', robotId: 'pb-dj', key: 'my-own-secret-key' } })
    expect(r.status).toBe(200)
    await until(async () => (await speaker()).state === 'waiting' && !(await speaker()).problem, 'it to wait for a phone')
    expect(await speaker()).toMatchObject({ problem: null, name: 'pb-dj', hasKey: true, version: '9.9.9.1' })
    for (const path of ['/api/music', '/api/settings', '/api/backup']) expect((await s.api(path)).text).not.toContain('my-own-secret-key')
    const running = execFileSync('ps', ['axww', '-o', 'args'], { encoding: 'utf8' }).split('\n').filter((l) => l.includes(s.dataDir))
    expect(running.length).toBeGreaterThan(1)
    expect(running.some((l) => l.includes('my-own-secret-key'))).toBe(false)
    expect(statSync(join(s.dataDir, 'spotify')).mode & 0o777).toBe(0o700)
  })

  it('plays on the robot what the phone starts, at the right speed, and follows a skip', async () => {
    await dial()
    tap({ type: 'phone', do: 'pick' })
    tap({ type: 'command', command: 'play' })
    expect(await told('music')).toMatchObject({ path: '/api/device/music/spotify', title: 'Sultans of Swing by Dire Straits' })
    music = true
    expect((await s.api('/api/music')).json.robots[0]).toMatchObject({ own: 'speaker', playing: { title: 'Sultans of Swing by Dire Straits', where: 'me' } })
    const { pcm, took } = await listen(4000, () => void s.api('/api/music/play', { body: { action: 'next', robotId: 'pb-dj' } }))
    // As much sound as time went by, and about a second to be going on with.
    const seconds = pcm.length / 2 / RATE
    expect(seconds).toBeGreaterThan(took / 1000 + 0.3)
    expect(seconds).toBeLessThan(took / 1000 + 1.6)
    // (The first half second may hold the silence that was in the pipe.)
    const first = pcm.subarray(RATE, RATE * 3)
    const last = pcm.subarray(pcm.length - RATE)
    expect(tone(first, 440)).toBeGreaterThan(0.15)
    expect(tone(first, 1000)).toBeLessThan(0.02)
    expect(tone(last, 1000)).toBeGreaterThan(0.15)
    expect(tone(last, 440)).toBeLessThan(0.02)
    expect((await s.api('/api/music')).json.robots[0].playing.title).toBe('Money for Nothing by Dire Straits')
  }, 40_000)

  it('gives the sound to that robot and to nobody else', async () => {
    const other = robot(s, 'pb-other')
    await other.pair()
    expect((await other.get('/api/device/music/spotify')).status).toBe(404)
    expect((await s.api('/api/device/music/spotify')).status).toBe(401)
  })

  it('waits while the robot talks, and goes on by itself', async () => {
    await new Promise((r) => setTimeout(r, 1500)) // (a sound that ends within three seconds of starting is taken for the one before)
    music = false
    mode = 'speaking'
    await beat([{ type: 'music_end' }])
    await until(async () => !(await speaker()).playing, 'Spotify to be paused')
    // As long as it takes.
    for (let i = 0; i < 10; i++) {
      expect((await beat()).filter((c) => c.type === 'music')).toEqual([])
      await new Promise((r) => setTimeout(r, 300))
    }
    mode = 'idle'
    expect(await told('music')).toMatchObject({ path: '/api/device/music/spotify' })
    music = true
    await until(async () => (await speaker()).playing, 'Spotify to go on')
  }, 40_000)

  it('stops on the robot when the phone pauses or moves the music elsewhere, and starts again', async () => {
    tap({ type: 'command', command: 'pause' })
    await told('music_stop')
    music = false
    await beat([{ type: 'music_end' }])
    tap({ type: 'command', command: 'play' })
    await told('music')
    music = true
    tap({ type: 'phone', do: 'away' })
    await told('music_stop')
    music = false
    expect((await s.api('/api/music')).json.robots.find((r: { id: string }) => r.id === 'pb-dj').playing).toBeNull()
  }, 40_000)

  it('a tap on its head pauses Spotify too, and "stop" on the portal as well', async () => {
    tap({ type: 'phone', do: 'pick' })
    tap({ type: 'command', command: 'play' })
    await told('music')
    await beat([{ type: 'touch' }])
    await until(async () => !(await speaker()).playing, 'Spotify to be paused by the tap')
    tap({ type: 'command', command: 'play' })
    await told('music')
    expect((await s.api('/api/music/play', { body: { action: 'stop', robotId: 'pb-dj' } })).json.stopped).toBe(true)
    await told('music_stop')
    expect((await speaker()).playing).toBe(false)
  }, 40_000)

  it('fetches a new player when Spotify says this one is too old, and is still signed in', async () => {
    const before = downloads
    tap({ type: 'phone', do: 'expire' })
    await until(async () => downloads > before && (await speaker()).state === 'ready', 'the new player', 25_000)
  }, 40_000)

  it('switched off it stops, and removed it leaves nothing behind', async () => {
    await s.api('/api/music/speaker', { body: { action: 'off' } })
    expect(await speaker()).toMatchObject({ state: 'off', on: false, hasKey: true })
    await until(async () => !existsSync(join(s.dataDir, 'spotify/data/ws.port')), 'the player to end')
    await s.api('/api/music/speaker', { body: { action: 'forget' } })
    expect(existsSync(join(s.dataDir, 'spotify'))).toBe(false)
  })
})
