import { freshData, secretOf } from './setup'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { holdingCommands, MusicError, pcmStream, playMusic } from '../../server/utils/music'
import { announce, pair, takeCommands } from '../../server/utils/robots'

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
