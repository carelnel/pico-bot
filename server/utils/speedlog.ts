// The internet speed over time: every result, and tests that run by themselves a few times a day.
import type { SpeedLog, SpeedResult } from '../../shared/speedtest'
import { kvGet, kvSet, now, useDb } from './db'
import { anyDemo } from './demo'
import { speedAgreed, startSpeedTest } from './speedtest'

const KEEP_DAYS = 400
const PER_DAY = 'speedtest:per-day'
const NEXT = 'speedtest:next'
const HOUR = 3600_000

/** Null: a test that ran by itself and did not work, which is worth seeing in the chart too. */
export function logSpeed(result: SpeedResult | null, auto: boolean): void {
  useDb().prepare('INSERT INTO speed_log (at, down, up, ping, place, auto) VALUES (?, ?, ?, ?, ?, ?)').run(result?.at ?? now(), result?.down ?? null, result?.up ?? null, result?.ping ?? null, result?.place ?? '', auto ? 1 : 0)
  useDb().prepare('DELETE FROM speed_log WHERE at < ?').run(new Date(Date.now() - KEEP_DAYS * 24 * HOUR).toISOString())
}

const perDay = () => kvGet<number>(PER_DAY, 0)

export function speedLog(days: number): SpeedLog {
  const rows = useDb().prepare('SELECT at, down, up, ping, auto FROM speed_log WHERE at >= ? ORDER BY at').all(new Date(Date.now() - days * 24 * HOUR).toISOString()) as unknown as { at: string; down: number | null; up: number | null; ping: number | null; auto: number }[]
  const next = kvGet<number | null>(NEXT, null)
  return { agreed: speedAgreed(), perDay: perDay(), next: perDay() && speedAgreed() && next ? new Date(next).toISOString() : null, points: rows.map((r) => ({ ...r, auto: Boolean(r.auto) })) }
}

/**
 * When the next test runs. Measurement Lab asks programs to test at random moments, so that not
 * everybody's do so on the hour: the wait is drawn at random round the average, never very short
 * and never so long that a day goes by without one.
 */
export function nextWait(times: number, random = Math.random()): number {
  const mean = (24 / times) * HOUR
  return Math.min(mean * 2, Math.max(mean / 4, -Math.log(1 - random * 0.999) * mean))
}

export function setSpeedSchedule(times: number): void {
  kvSet(PER_DAY, times || null)
  kvSet(NEXT, times ? Date.now() + 2 * 60_000 : null)
}

/** Called every minute. */
export function tickSpeedTests(): void {
  const times = perDay()
  if (!times || !speedAgreed()) return
  const next = kvGet<number>(NEXT, 0)
  if (Date.now() < next) return
  // Not over somebody's slow hotspot, and not in the way of a show.
  if (anyDemo()) return void kvSet(NEXT, Date.now() + HOUR)
  // Never more in any 24 hours than was asked for, however the dice fall.
  const { n } = useDb().prepare('SELECT COUNT(*) AS n FROM speed_log WHERE auto = 1 AND at > ?').get(new Date(Date.now() - 24 * HOUR).toISOString()) as { n: number }
  if (n >= times) return void kvSet(NEXT, Date.now() + HOUR)
  const started = startSpeedTest(null, false, { auto: true })
  kvSet(NEXT, Date.now() + (started.ok ? nextWait(times) : HOUR / 4))
}
