import { freshData, secretOf } from './setup'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { holdingCommands, MusicError, pcmStream, playMusic, stopMusic, tickNowPlaying } from '../../server/utils/music'
import { kvSet } from '../../server/utils/db'
import { announce, pair, takeCommands, touchRobot } from '../../server/utils/robots'
import { updateSection } from '../../server/utils/settings'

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
