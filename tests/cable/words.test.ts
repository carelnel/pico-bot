// What a robot says over the cable, explained (shared/cable.ts), and how loud it hears (shared/miclevel.ts).
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { answersTo, CableReader, explainLine } from '../../shared/cable'
import { helpItems } from '../../shared/help'
import { decibels, judgeMic, levelled, meter, micFrame, micStep, MIC_FRAME, shiftOfStep } from '../../shared/miclevel'

const read = (text: string) => {
  const r = new CableReader()
  // In bits, as a cable delivers it.
  for (let i = 0; i < text.length; i += 7) r.feed(text.slice(i, i + 7))
  return r
}
const START = 'pico-bot starts in 3 s. Hold the BOOT button, or press Ctrl+C, to stop it.\r\nWi-Fi: looking for home\r\n'

describe('a robot on the cable', () => {
  it('follows the road from power to paired', () => {
    const r = read(`${START}Wi-Fi: joined home, address 192.168.1.40\r\nServer: asking http://192.168.1.20:8095\r\nPairing code: 0482 for pb-1a2b\r\n`)
    expect([...r.reached]).toEqual(['start', 'wifi', 'server'])
    expect(r).toMatchObject({ code: '0482', robotId: 'pb-1a2b', stuck: null })
    r.feed('Server: paired, all is well\r\n')
    expect([...r.reached]).toEqual(['start', 'wifi', 'server', 'pair'])
    expect(r.code).toBeNull()
  })

  it('says where it is stuck and why, and forgets that once it is past it', () => {
    const r = read(`${START}Wi-Fi: could not join home (password)\r\n`)
    expect(r.stuck).toBe('wifi')
    expect(r.findings.at(-1)).toMatchObject({ tone: 'bad', title: 'The Wi-Fi password is wrong' })
    r.feed('Wi-Fi: my own hotspot is open: Pico-Bot-Setup\r\nWi-Fi: joined home, address 10.0.0.4\r\nServer: asking http://10.0.0.2:8095\r\nhello failed: [Errno 113] EHOSTUNREACH\r\n')
    expect(r.stuck).toBe('server')
    expect(r.findings.some((f) => /password|hotspot/.test(f.title))).toBe(false)
    expect(r.findings.at(-1)!.advice).toMatch(/guest network/)
  })

  it('keeps the crash in sight after the restart that follows it', () => {
    const r = read(`${START}pico-bot crashed:\r\nTraceback (most recent call last):\r\n  File "main.py", line 90, in <module>\r\nImportError: no module named 'life'\r\nRestarting in 10 s. Press Ctrl+C to stop.\r\n${START.split('\n')[0]}\n`)
    expect(r.findings.map((f) => f.key)).toContain('import-life')
    expect(r.findings.find((f) => f.key === 'import-life')!.title).toContain('life.py')
    r.feed('Wi-Fi: looking for home\r\n')
    expect(r.findings.map((f) => f.key)).not.toContain('import-life')
  })

  it('knows what the chip itself prints', () => {
    for (const [line, key] of [
      ['E BOD: Brownout detector was triggered', 'brownout'], ['invalid header: 0xffffffff', 'empty'], ['waiting for download', 'download'],
      ['Guru Meditation Error: Core  1 panic\'ed (LoadProhibited). Exception was unhandled.', 'panic'], ['MemoryError: memory allocation failed, allocating 115200 bytes', 'memory'],
      ['E (218) octal_psram: PSRAM ID read error: 0x00ffffff, PSRAM chip not found or not supported', 'psram'],
    ] as const) expect(explainLine(line)?.key, line).toBe(key)
    expect(explainLine('just something')).toBeNull()
  })

  it('leaves MicroPython\'s own prompts out', () => {
    expect(read('raw REPL; CTRL-B to exit\r\n>>> \r\nhello\r\n\x04\x04>').lines).toEqual(['hello'])
  })

  it('only sends people to help that exists', () => {
    const source = readFileSync('shared/cable.ts', 'utf8')
    const ids = [...source.matchAll(/help: '([\w-]+)'/g)].map((m) => m[1]!)
    expect(ids.length).toBeGreaterThan(4)
    for (const id of ids) expect(helpItems.some((h) => h.id === id), id).toBe(true)
  })

  it('has buttons for the questions the check-up and the board tests ask', () => {
    const asks = [...readdirSync('boardtests').filter((f) => f.endsWith('.py')).map((f) => `boardtests/${f}`), 'firmware/checkup.py']
      .flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/input\((?:question \+ )?'([^']*)'\)/g)].map((m) => m[1]!))
    expect(asks.length).toBeGreaterThan(8)
    for (const q of asks) {
      const r = new CableReader()
      r.feed(q.startsWith(' [') ? `Did it light up?${q}` : q)
      expect(r.question, q).not.toBeNull()
      // The name of a Wi-Fi and its password can't be a button.
      expect(Boolean(answersTo(r.question!)), q).toBe(!/Type the name|password/.test(q))
    }
  })
})

/** A recording: words of `loud` with pauses of `quiet` between them. */
function speech(loud: number, quiet: number, seconds = 5): Int16Array {
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  return Int16Array.from({ length: seconds * 16000 }, (_, i) => {
    const speaking = Math.floor(i / 5000) % 3 !== 2
    return Math.max(-32768, Math.min(32767, Math.round((speaking ? Math.sin(i / 9) * loud * (0.6 + 0.4 * Math.sin(i / 700)) : 0) + noise() * quiet)))
  })
}
const frames = (pcm: Int16Array) => Array.from({ length: Math.floor(pcm.length / MIC_FRAME) }, (_, i) => micFrame(pcm.subarray(i * MIC_FRAME, (i + 1) * MIC_FRAME)))

describe('how loud a robot hears', () => {
  it('leaves a good setting alone', () => {
    expect(judgeMic(frames(speech(11_000, 60)), 14)).toMatchObject({ verdict: 'fine', shift: 14 })
    expect(judgeMic(frames(speech(6_500, 60)), 14)).toMatchObject({ verdict: 'fine', shift: 14 })
  })

  it('turns a faint one up until a voice lands where it should', () => {
    const report = judgeMic(frames(speech(900, 8)), 14)
    expect(report.verdict).toBe('quiet')
    const after = 900 * 2 ** (14 - report.shift)
    expect(after).toBeGreaterThan(5_000)
    expect(after).toBeLessThan(20_000)
    // And then it stays there.
    expect(judgeMic(frames(speech(after, 60)), report.shift).verdict).toBe('fine')
    expect(judgeMic(frames(speech(500, 4)), 9)).toMatchObject({ verdict: 'quiet', shift: 9 })
  })

  it('turns one that is cut off down', () => {
    expect(judgeMic(frames(speech(90_000, 100)), 12)).toMatchObject({ verdict: 'loud', shift: 14 })
  })

  it('tells a dead wire, an empty room and a hum apart', () => {
    expect(judgeMic(frames(new Int16Array(80_000)), 14).verdict).toBe('dead')
    expect(judgeMic(frames(new Int16Array(80_000).fill(-1)), 14).verdict).toBe('dead')
    expect(judgeMic(frames(speech(0, 40)), 14).verdict).toBe('unheard')
    expect(judgeMic(frames(speech(0, 4000)), 14).verdict).toBe('noisy')
    expect(judgeMic([], 14).verdict).toBe('dead')
  })

  it('has a meter from 0 to 1 and steps from 1 to 10', () => {
    expect(decibels(32768)).toBe(0)
    expect(meter(0)).toBe(0)
    expect(meter(32768)).toBe(1)
    expect([18, 14, 9].map(micStep)).toEqual([1, 5, 10])
    expect(shiftOfStep(micStep(12))).toBe(12)
    expect(Math.max(...levelled(Int16Array.of(100, -200, 50)).map(Math.abs))).toBe(200 * 64)
  })
})
