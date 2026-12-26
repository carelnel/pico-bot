import { freshData, secretOf } from './setup'
import { spawnSync } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { matchCommand } from '../../shared/commands'
import { DIAL_MARKS, dialAmount, speedFigure, speedLine, speedWords } from '../../shared/speedtest'
import { findServers, measureDownload, measurePing, measureUpload } from '../../server/utils/ndt7'
import { kvSet } from '../../server/utils/db'
import { announce, commandHistory, pair, takeCommands } from '../../server/utils/robots'
import { updateSection } from '../../server/utils/settings'
import { agreeToSpeedTests, speedHistory, speedLines, speedState, startSpeedTest } from '../../server/utils/speedtest'
import { findMicropython } from '../firmware/bench'
import { startFakeNdt } from '../speedtest/fake-ndt.mjs'

// No personalities of its own in tests: the ready-made lines are used.
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

let fake: Awaited<ReturnType<typeof startFakeNdt>> | null = null
afterEach(async () => {
  await fake?.close()
  fake = null
  delete process.env.PICO_BOT_SPEEDTEST_URL
})
const finished = async () => {
  for (let i = 0; i < 300 && speedState().running; i++) await new Promise((r) => setTimeout(r, 100))
  return speedState()
}

describe('the dial', () => {
  it('spaces its marks evenly and stops at the top', () => {
    DIAL_MARKS.forEach((m, i) => expect(dialAmount(m)).toBeCloseTo(i / 8))
    expect(dialAmount(75)).toBeCloseTo(4.5 / 8)
    expect(dialAmount(-3)).toBe(0)
    expect(dialAmount(5000)).toBe(1)
  })

  it('shows and says speeds the way people do', () => {
    expect(speedFigure(8.44)).toEqual({ figure: '8.4', unit: 'Mbps' })
    expect(speedFigure(244.6)).toEqual({ figure: '245', unit: 'Mbps' })
    expect(speedFigure(1180)).toEqual({ figure: '1.2', unit: 'Gbps' })
    expect(speedWords(8.44)).toBe('8 point 4 megabits')
    expect(speedWords(79.9)).toBe('80 megabits')
    expect(speedWords(1)).toBe('1 megabit')
    expect(speedWords(1180)).toBe('1 point 2 gigabits')
  })

  it('tells the robot in lines it can split on spaces', () => {
    const s = { phase: 'download' as const, mbps: 245.26, progress: 0.4, down: null, up: null, ping: null }
    expect(speedLine(s)).toBe('down 245.3 40')
    expect(speedLine({ ...s, phase: 'done', down: 245.26, up: 38.14, ping: 11.6 })).toBe('done 245.3 38.1 12')
    expect(speedLine({ ...s, phase: 'done', down: 245.26, up: 38.14 })).toBe('done 245.3 38.1 -1')
    expect(speedLine({ ...s, phase: 'ping' })).toBe('ping -1')
    expect(speedLine({ ...s, phase: 'ping', ping: 0.3 })).toBe('ping 1')
  })

  const mp = findMicropython()
  it.skipIf(!mp)('is the same sum on the robot', () => {
    const speeds = [0, 0.4, 5, 7.5, 19.9, 80, 99.4, 99.6, 245.26, 994, 996, 1180, 5000]
    const out = spawnSync(mp!, ['-c', `import sys\nsys.path.insert(0, 'firmware')\nsys.path.insert(0, 'tests/firmware/stubs')\nimport speed\nfor v in ${JSON.stringify(speeds)}:\n    print('%.6f' % speed.amount(v), *speed.figure(v))\nprint(speed.arrows(False)[:16], speed.arrows(True)[:16])`], { encoding: 'utf8' })
    const lines = out.stdout.trim().split('\n')
    expect(lines.length, out.stderr).toBe(speeds.length + 1)
    speeds.forEach((v, i) => {
      const [amount, figure, unit] = lines[i]!.split(' ')
      expect(Number(amount)).toBeCloseTo(dialAmount(v), 5)
      expect({ figure, unit: unit!.toLowerCase() }).toEqual({ figure: speedFigure(v).figure, unit: speedFigure(v).unit.toLowerCase() })
    })
    // The arrow points down while downloading and up while uploading.
    expect(lines.at(-1)).toBe('181818187e3c1800 00183c7e18181818')
  })
})

describe('asking for a speed test', () => {
  it('is understood said several ways, and nothing else is', () => {
    for (const said of ['run a speed test', 'speed test', 'do an internet speed test please', 'how fast is the internet', 'how fast is my wifi', 'test the wi-fi speed', 'check the internet speed', 'what\'s my download speed', 'run another speed test']) {
      expect(matchCommand(said)?.key, said).toBe('speedtest')
    }
    for (const said of ['how fast is a cheetah', 'test the microphone', 'what is the speed of light', 'how fast can you talk']) expect(matchCommand(said)?.key, said).not.toBe('speedtest')
  })
})

describe('measuring', () => {
  it('measures download, upload and ping against a test server', async () => {
    fake = await startFakeNdt({ down: 60, up: 12, seconds: 2, rtt: 9 })
    process.env.PICO_BOT_SPEEDTEST_URL = fake.locate
    const [server] = await findServers('1.2.3')
    expect(server!.place).toBe('Johannesburg, ZA')
    const live: number[] = []
    const down = await measureDownload(server!.download, (s) => live.push(s.mbps))
    expect(down.mbps).toBeGreaterThan(50)
    expect(down.mbps).toBeLessThan(70)
    expect(down.ping).toBe(9)
    expect(live.length).toBeGreaterThan(4)
    const up = await measureUpload(server!.upload, () => {})
    expect(up.mbps).toBeGreaterThan(10)
    expect(up.mbps).toBeLessThan(14)
    expect(fake.seen.protocols).toEqual(['net.measurementlab.ndt.v7', 'net.measurementlab.ndt.v7'])
  }, 30_000)

  // Seen on the real service: one report of what arrived, then silence. The dial stayed at nought
  // for the whole upload, and the result was whatever the first quarter second had been.
  it.each([[1], [0]])('shows the upload as it goes when the test server reports only %i time(s)', async (reports) => {
    fake = await startFakeNdt({ up: 16, reports })
    const live: number[] = []
    const up = await measureUpload(`${fake.ws}/ndt/v7/upload`, (s) => live.push(s.mbps))
    // (Counted on this side, on a machine busy with other tests: near enough, and nowhere near the first moment's figure.)
    expect(up.mbps).toBeGreaterThan(10)
    expect(up.mbps).toBeLessThan(20)
    const later = live.slice(Math.floor(live.length / 3))
    const seen = later.map((v) => v.toFixed(0)).join(' ')
    expect(later.every((v) => v > 0 && v < 48), seen).toBe(true)
    const mean = later.reduce((a, b) => a + b, 0) / later.length
    expect(mean, seen).toBeGreaterThan(8)
    expect(mean, seen).toBeLessThan(24)
  }, 30_000)

  it('measures the ping by knocking on the test server\'s door', async () => {
    fake = await startFakeNdt({})
    const ping = await measurePing(`${fake.ws}/ndt/v7/download`)
    expect(ping).toBeGreaterThan(0)
    expect(ping).toBeLessThan(200)
    expect(await measurePing('ws://127.0.0.1:9/ndt/v7/download')).toBeNull()
  })

  it('says so when the test server turns it away', async () => {
    fake = await startFakeNdt({ refuse: true })
    await expect(measureDownload(`${fake.ws}/ndt/v7/download`, () => {})).rejects.toThrow(/did not send/)
    await expect(measureUpload(`${fake.ws}/ndt/v7/upload`, () => {})).rejects.toThrow(/did not take/)
  })
})

describe('a speed test from start to end', () => {
  beforeEach(() => {
    freshData()
    pair('pb-one', announce({ id: 'pb-one', secret: secretOf(1), capabilities: { speedtest: true } }, undefined).code!)
  })

  it('counts the tests that failed too, and stops at the day\'s limit', async () => {
    process.env.PICO_BOT_SPEEDTEST_URL = 'http://127.0.0.1:9/none'
    agreeToSpeedTests(true)
    kvSet('speedtest:started', [Date.now() - 25 * 3600_000, ...Array.from({ length: 19 }, () => Date.now() - 1000)])
    expect(startSpeedTest(null)).toEqual({ ok: true })
    expect((await finished()).phase).toBe('failed')
    expect(startSpeedTest(null)).toEqual({ ok: false, why: 'limit' })
  }, 30_000)

  it('says the result on do not disturb only to somebody who asked the robot', async () => {
    fake = await startFakeNdt({ down: 40, up: 8, seconds: 1 })
    process.env.PICO_BOT_SPEEDTEST_URL = fake.locate
    agreeToSpeedTests(true)
    updateSection('sound', { mode: 'dnd' })
    const said = () => commandHistory('pb-one', 50, undefined, true).filter((c) => c.type === 'say').length
    // (A robot that shows its dial, so the test doesn't wait for one.)
    const watch = () => setTimeout(() => void speedLines().next(), 300)
    startSpeedTest('pb-one', true)
    watch()
    await finished()
    await new Promise((r) => setTimeout(r, 1800))
    expect(said()).toBe(0)
    startSpeedTest('pb-one', true, { asked: true })
    watch()
    await finished()
    await vi.waitFor(() => expect(said()).toBe(1), { timeout: 5000 })
  }, 90_000)

  it('waits to be switched on, runs one at a time, and keeps the result', async () => {
    fake = await startFakeNdt({ down: 40, up: 8, seconds: 2 })
    process.env.PICO_BOT_SPEEDTEST_URL = fake.locate
    expect(startSpeedTest(null)).toEqual({ ok: false, why: 'setup' })
    agreeToSpeedTests(true)
    expect(startSpeedTest(null)).toEqual({ ok: true })
    expect(startSpeedTest(null)).toEqual({ ok: false, why: 'busy' })
    // What a robot watching would read: it starts with how things stand and ends with the result.
    const lines: string[] = []
    for await (const l of speedLines()) lines.push(l.trim())
    expect(lines[0]).toMatch(/^(wait|find)$/)
    // The ping has its own moment on the dial: first that it is being measured, then the figure.
    expect(lines.indexOf('ping -1')).toBeGreaterThan(0)
    expect(lines.findIndex((l) => /^ping [1-9]/.test(l))).toBeGreaterThan(lines.indexOf('ping -1'))
    expect(lines.findIndex((l) => /^down /.test(l))).toBeGreaterThan(lines.findIndex((l) => /^ping [1-9]/.test(l)))
    expect(lines.some((l) => /^down \d/.test(l))).toBe(true)
    expect(lines.some((l) => /^up \d/.test(l))).toBe(true)
    expect(lines.at(-1)).toMatch(/^done (39|4\d)\.\d [78]\.\d 12$/)
    const s = await finished()
    expect(s.phase).toBe('done')
    expect(speedHistory()).toHaveLength(1)
    expect(speedHistory()[0]!.down).toBeGreaterThan(35)
    // Nobody is watching any more: the lines say so at once.
    const after: string[] = []
    for await (const l of speedLines()) after.push(l.trim())
    expect(after).toEqual(['fail'])
  }, 40_000)

  it('fails kindly, and keeps nothing, when the service cannot be reached', async () => {
    process.env.PICO_BOT_SPEEDTEST_URL = 'http://127.0.0.1:9/nowhere'
    agreeToSpeedTests(true)
    expect(startSpeedTest(null, false)).toEqual({ ok: true })
    const s = await finished()
    expect(s.phase).toBe('failed')
    expect(s.error).toMatch(/could not be reached/)
    expect(speedHistory()).toHaveLength(0)
  })

  it('stops after enough tests for one day', () => {
    agreeToSpeedTests(true)
    const at = new Date().toISOString()
    kvSet('speedtest:history', Array.from({ length: 20 }, () => ({ at, down: 50, up: 10, ping: 9, place: '', robotId: null })))
    expect(startSpeedTest('pb-one')).toEqual({ ok: false, why: 'limit' })
    expect(takeCommands('pb-one').some((c) => c.type === 'speedtest')).toBe(false)
  })
})
