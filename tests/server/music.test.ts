import { freshData, secretOf } from './setup'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { holdingCommands, MusicError, musicStopsIn, nowPlaying, pcmStream, playMusic, stopMusic, stopMusicIn, tickMusic, tickNowPlaying } from '../../server/utils/music'
import { kvSet } from '../../server/utils/db'
import { announce, pair, takeCommands, touchRobot } from '../../server/utils/robots'
import { updateSection } from '../../server/utils/settings'
import { buildDate, speakerName } from '../../server/utils/soloist'
import { tickTickers } from '../../server/utils/ticker'

// A stand-in for ffmpeg, so these run where it isn't installed: it prints its arguments.
const bin = mkdtempSync(join(tmpdir(), 'pico-bot-bin-'))
writeFileSync(join(bin, 'ffmpeg'), '#!/bin/sh\necho "$@"\n')
chmodSync(join(bin, 'ffmpeg'), 0o755)
process.env.PATH = `${bin}${delimiter}${process.env.PATH}`

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const text = async (stream: NodeJS.ReadableStream) => {
  let out = ''
  for await (const chunk of stream) out += chunk
  return out
}

beforeEach(() => {
  freshData()
  for (const [id, n] of [['pb-one', 1], ['pb-two', 2]] as const) {
    pair(id, announce({ id, secret: secretOf(n), firmware: 'sim', capabilities: { audio: 'i2s' } }, undefined).code!)
    takeCommands(id)
  }
})

describe('two robots asking for music at the same moment', () => {
  it('each get their own commands: one robot\'s held-back music never lands on the other', async () => {
    // Robot one's answer is still being worked out (its commands are held until it has spoken)...
    const one = holdingCommands(async () => {
      await sleep(40)
      const played = await playMusic('pb-one', 'radio')
      await sleep(40)
      return played
    })
    // ...when robot two's music starts for another reason (the Music page, an alarm).
    await sleep(10)
    await playMusic('pb-two', 'radio')
    await sleep(40)
    const forTwo = takeCommands('pb-two')
    expect(forTwo.some((c) => c.type === 'music')).toBe(true)

    const held = await one
    expect(held.commands.some((c) => c.type === 'music')).toBe(true)
    expect(held.commands.filter((c) => c.type === 'music')).toHaveLength(1)
    // Nothing of robot one's was sent early, and nothing more turned up for robot two.
    expect(takeCommands('pb-one')).toHaveLength(0)
    expect(takeCommands('pb-two')).toHaveLength(0)
  })
})

describe('what ffmpeg is allowed to open', () => {
  it('a radio station must be a web address', () => {
    for (const input of ['file:///etc/passwd', '/etc/passwd', 'concat:/etc/passwd|/etc/hosts', 'pipe:0', '-version', 'ftp://example.com/x.mp3']) {
      expect(() => pcmStream(input, true), input).toThrow(MusicError)
    }
  })

  it('is held to the web for stations and to files for your own music', async () => {
    const live = await text(pcmStream('https://radio.example/stream', true).stream)
    expect(live).toMatch(/-protocol_whitelist http,https,tcp,tls,crypto,httpproxy .*-i https:\/\/radio\.example\/stream/)
    const file = await text(pcmStream('/music/Some Song.mp3', false).stream)
    expect(file).toMatch(/-protocol_whitelist file .*-i file:\/music\/Some Song\.mp3/)
  })
})

describe('what is playing, on its face', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  const songs = (id: string) => takeCommands(id).filter((c) => c.type === 'playing').map((c) => c.payload) as { on: boolean; title?: string[]; seconds?: number; at?: number; own?: boolean }[]
  const panels = () => {
    announce({ id: 'pb-one', secret: secretOf(1), firmware: 'sim', capabilities: { audio: 'i2s', panels: 1 } }, undefined)
    for (const id of ['pb-one', 'pb-two']) touchRobot(id, { mode: 'idle' }, undefined)
  }

  it('shows a radio station the robot plays, and only scrolls it on one that cannot', async () => {
    panels()
    await playMusic('pb-one', 'radio')
    await playMusic('pb-two', 'radio')
    expect(songs('pb-one')).toEqual([expect.objectContaining({ on: true, own: true, seconds: 15, artist: ['RADIO'] })])
    expect(takeCommands('pb-two').map((c) => c.type)).toEqual(expect.arrayContaining(['music', 'matrix']))
    updateSection('face', { nowPlaying: 'off' }, 'pb-one')
    await playMusic('pb-one', 'radio')
    expect(takeCommands('pb-one').map((c) => c.type)).toEqual(expect.arrayContaining(['music', 'matrix']))
    for (const id of ['pb-one', 'pb-two']) await stopMusic(id)
  })

  it('follows Spotify: each song once, the next when it comes, and gone when it stops', async () => {
    panels()
    updateSection('face', { nowPlaying: 'while', nowPlayingAll: true })
    kvSet('spotify-tokens', { access: 'a', refresh: 'r', expiresAt: Date.now() + 3600_000, name: 'someone' })
    let state: unknown = null
    const asked = vi.fn(async () => new Response(state ? JSON.stringify(state) : null, { status: state ? 200 : 204 }))
    vi.stubGlobal('fetch', asked)
    const song = (uri: string, name: string, at: number) => ({ is_playing: true, progress_ms: at * 1000, item: { uri, name, duration_ms: 240_000, artists: [{ name: 'Dire Straits' }] } })
    // (Spotify is asked again after a few seconds; here the clock is simply moved on.)
    const later = Date.now()
    vi.useFakeTimers({ toFake: ['Date'] })
    const look = async (seconds: number) => {
      vi.setSystemTime(later + seconds * 1000)
      for (const id of ['pb-one', 'pb-two']) touchRobot(id, { mode: 'idle' }, undefined)
      await tickNowPlaying()
      return songs('pb-one')
    }
    state = song('a', 'Sultans of Swing', 10)
    expect(await look(30)).toEqual([expect.objectContaining({ on: true, title: ['SULTANS OF SWING'], at: 10, duration: 240 })])
    const calls = asked.mock.calls.length
    expect(await look(31)).toEqual([])
    expect(asked.mock.calls.length).toBe(calls)
    state = song('a', 'Sultans of Swing', 16)
    expect(await look(36)).toEqual([])
    // Skipped ahead in it: the ring follows.
    state = song('a', 'Sultans of Swing', 100)
    expect(await look(42)).toEqual([expect.objectContaining({ at: 100 })])
    state = song('b', 'Lady Writer', 0)
    expect(await look(48)).toEqual([expect.objectContaining({ title: ['LADY WRITER'] })])
    state = null
    expect(await look(54)).toEqual([expect.objectContaining({ on: false })])
    expect(await look(80)).toEqual([])
    expect(songs('pb-two')).toEqual([])
  })
})

describe('Spotify on the robot\'s own speaker', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('asked by voice for something, only the robot that is the speaker plays it, once it has answered', async () => {
    kvSet('spotify-tokens', { access: 'a', refresh: 'r', expiresAt: Date.now() + 3600_000, name: 'someone' })
    kvSet('spotify-speaker', { on: true, robotId: 'pb-one' })
    updateSection('music', { spotifyDevice: speakerName()! })
    const asked: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      asked.push(`${init?.method} ${new URL(url).pathname}`)
      if (url.endsWith('/devices')) return new Response(JSON.stringify({ devices: [{ id: 'tv', name: 'TV', type: 'TV', is_active: true }, { id: 'robot', name: speakerName(), type: 'Speaker', is_active: false }] }))
      if (url.includes('/me/tracks')) return new Response(JSON.stringify({ items: [{ track: { uri: 'spotify:track:1', name: 'One' } }] }))
      return new Response(null, { status: 204 })
    }))
    const one = await holdingCommands(() => playMusic('pb-one', 'my liked songs'))
    expect(one.result).toMatchObject({ source: 'speaker', where: 'me', title: 'your liked songs' })
    expect(asked).toContain('PUT /v1/me/player/play')
    // Its sound starts when Spotify's player says so, not over the robot's own answer.
    expect(one.commands).toEqual([])
    expect(takeCommands('pb-one')).toEqual([])
    expect(nowPlaying('pb-one')?.source).toBe('speaker')
    // Another robot can start it too, and says where it plays.
    expect(await playMusic('pb-two', 'my liked songs')).toMatchObject({ where: speakerName() })
    expect(nowPlaying('pb-two')).toBeNull()
    await stopMusic('pb-one')
    expect(nowPlaying('pb-one')).toBeNull()
  })

  it('stops when its time is up, with what is left of it on the face for a moment', async () => {
    kvSet('spotify-tokens', { access: 'a', refresh: 'r', expiresAt: Date.now() + 3600_000, name: 'someone' })
    kvSet('spotify-speaker', { on: true, robotId: 'pb-one' })
    updateSection('music', { spotifyDevice: speakerName()! })
    announce({ id: 'pb-one', secret: secretOf(1), firmware: 'sim', capabilities: { audio: 'i2s', ticker: 1, sketches: 1 } }, undefined)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url.endsWith('/devices') ? JSON.stringify({ devices: [{ id: 'robot', name: speakerName(), type: 'Speaker', is_active: true }] }) : url.includes('/me/tracks') ? JSON.stringify({ items: [{ track: { uri: 'spotify:track:1', name: 'One' } }] }) : null, { status: url.endsWith('/devices') || url.includes('/me/tracks') ? 200 : 204 })))
    vi.useFakeTimers({ toFake: ['Date'] })
    const told = () => {
      touchRobot('pb-one', { mode: 'speaking' }, undefined)
      tickTickers()
      return takeCommands('pb-one').map((c) => c.payload)
    }
    await playMusic('pb-one', 'my liked songs')
    stopMusicIn('pb-one', 60)
    expect(told()).toMatchObject([{ type: 'ticker', on: true, kind: 'music', total: 60, seconds: 15 }])
    vi.setSystemTime(Date.now() + 61_000)
    touchRobot('pb-one', { mode: 'speaking' }, undefined)
    tickMusic()
    await sleep(20)
    expect(nowPlaying('pb-one')).toBeNull()
    expect(musicStopsIn('pb-one')).toBeNull()
    expect(told()).toMatchObject([{ type: 'music_stop' }, { type: 'ticker', on: false }])
  })

  it('knows when a build was made, and does not guess', () => {
    expect(buildDate('soloist 1.3.7.345 build 1787077868 (20260818) (gb24005ef46) (linux/aarch64)')).toBe(1787077868000)
    expect(buildDate('soloist 2.0')).toBeNull()
    expect(buildDate('soloist 2.0 build 123456789')).toBeNull()
  })
})
