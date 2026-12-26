import { freshData } from './setup'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SpeedPoint } from '../../shared/speedtest'
import { median, speedSummary, testMegabytes } from '../../shared/speedtest'
import { closeDb, kvGet, kvSet, migrations, useDb } from '../../server/utils/db'
import { logSpeed, nextWait, setSpeedSchedule, speedLog, tickSpeedTests } from '../../server/utils/speedlog'
import { agreeToSpeedTests, speedState } from '../../server/utils/speedtest'
import { startFakeNdt } from '../speedtest/fake-ndt.mjs'

const HOUR = 3600_000
const result = (hoursAgo: number, down: number) => ({ at: new Date(Date.now() - hoursAgo * HOUR).toISOString(), down, up: 20, ping: 9, place: 'X', robotId: null })
afterEach(() => {
  vi.useRealTimers()
  delete process.env.PICO_BOT_SPEEDTEST_URL
})

describe('the internet speed over time', () => {
  it('begins with the results that were kept before', () => {
    const dir = freshData()
    closeDb()
    const db = new DatabaseSync(join(dir, 'pico-bot.db'))
    // Back to how the database was before these tables, with two results in the old list.
    db.exec(`DROP TABLE speed_log; DROP TABLE setting_changes; PRAGMA user_version = ${migrations.findIndex((m) => typeof m === 'string' && m.includes('CREATE TABLE speed_log'))}`)
    db.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('speedtest:history', JSON.stringify([result(2, 90), result(30, 80)]))
    db.close()
    useDb()
    expect(speedLog(7).points.map((p) => p.down)).toEqual([80, 90])
  })

  it('tests by itself, quietly, and never more often than asked', async () => {
    freshData()
    const fake = await startFakeNdt({ down: 80, up: 20, seconds: 2 })
    process.env.PICO_BOT_SPEEDTEST_URL = fake.locate
    setSpeedSchedule(2)
    kvSet('speedtest:next', 1)
    tickSpeedTests()
    expect(speedState().running).toBe(false)
    agreeToSpeedTests(true)
    tickSpeedTests()
    expect(speedState().running).toBe(true)
    expect(kvGet<number>('speedtest:next', 0)).toBeGreaterThan(Date.now() + 2 * HOUR)
    for (let i = 0; i < 300 && speedState().running; i++) await new Promise((r) => setTimeout(r, 100))
    await fake.close()
    expect(speedLog(7).points).toMatchObject([{ auto: true, down: expect.any(Number) }])
    logSpeed(result(5, 70), true)
    kvSet('speedtest:next', 1)
    tickSpeedTests()
    expect(speedState().running).toBe(false)
    setSpeedSchedule(0)
    expect(speedLog(7)).toMatchObject({ perDay: 0, next: null })
  }, 40_000)

  it('waits at random, about as long as it should on average', () => {
    const waits = Array.from({ length: 2000 }, (_, i) => nextWait(4, (i + 0.5) / 2000) / HOUR)
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(1.5)
    expect(Math.max(...waits)).toBeLessThanOrEqual(12)
    const mean = waits.reduce((a, b) => a + b) / waits.length
    expect(mean).toBeGreaterThan(4.5)
    expect(mean).toBeLessThan(7)
  })

  it('sums up what is usual, when it is slow, and what failed', () => {
    const at = (h: number, down: number | null): SpeedPoint => ({ at: String(h), down, up: down === null ? null : 10, ping: null, auto: true })
    const s = speedSummary([at(8, 100), at(9, 96), at(10, 104), at(19, 40), at(20, 50), at(21, 45), at(3, null), at(11, 101)], Number)
    expect(s.usual).toEqual({ down: 96, up: 10 })
    expect(s.parts).toEqual([{ label: 'Morning', down: 100.5, tests: 4 }, { label: 'Evening', down: 45, tests: 3 }])
    expect(s.slow.map((p) => p.down)).toEqual([45, 50, 40])
    expect(s.failed).toBe(1)
    expect(speedSummary([], Number).usual).toBeNull()
    expect(median([3, 1])).toBe(2)
    expect(testMegabytes(100, 20)).toBe(150)
  })
})
