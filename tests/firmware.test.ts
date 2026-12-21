import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { assetText } from '../server/utils/assetText'
import { firmwareFiles, zipBundle } from '../server/utils/firmware'

const dir = join(__dirname, '..', 'firmware')

describe('firmware zip', () => {
  it('turns server assets into text, whether they come back as a string or as bytes', () => {
    const source = readFileSync(join(dir, 'main.py'), 'utf8')
    expect(assetText(source)).toBe(source)
    expect(assetText(readFileSync(join(dir, 'main.py')))).toBe(source)
    expect(assetText(new TextEncoder().encode(source).buffer)).toBe(source)
    expect(assetText({ type: 'Buffer', data: [...Buffer.from(source)] })).toBe(source)
    expect(assetText(null)).toBeNull()
  })

  it('puts the real source of every firmware file in the zip, not a list of byte values', () => {
    // As the built server hands them over: bytes.
    const files = firmwareFiles.map((name) => ({ name, content: assetText(readFileSync(join(dir, name)))! }))
    const unzipped = unzipSync(zipBundle(files, 'pico-bot-test'))
    for (const name of firmwareFiles) {
      const text = strFromU8(unzipped[`pico-bot-test/${name}`]!)
      expect(text, name).toBe(readFileSync(join(dir, name), 'utf8'))
      expect(text, name).not.toMatch(/^\d+,\d+,\d+/)
    }
  })

  it('never lets the screen bus take a default MISO pin (GPIO37 is PSRAM on an ESP32-S3)', () => {
    const src = readFileSync(join(dir, 'picobot.py'), 'utf8')
    // Each machine.SPI(...) call, up to the end of its last line.
    const calls = src.split('machine.SPI(').slice(1).map((rest) => rest.slice(0, rest.search(/\)\s*\n/) + 1))
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) expect(call).toMatch(/miso=None/)
  })
})
