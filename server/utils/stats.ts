// Counting: one number per day, robot and thing counted ("talks", "present_s", "kind:weather").
// Everything the Stats page draws comes from here, so it keeps working however much history is pruned.
import { zonedDate } from '../../shared/clock'
import { badgeList, earned, type Totals } from '../../shared/badges'
import { kvGet, kvSet, useDb } from './db'
import { timeZone } from './settings'
import { isVirtual } from './virtual'

/** The day it is on the wall, as 2026-12-22. */
export function today(at = new Date()): string {
  const d = zonedDate(timeZone(), at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function wallHour(at = new Date()): number {
  return zonedDate(timeZone(), at).getHours()
}

export function tally(robotId: string, metric: string, by = 1, at = new Date()): void {
  // A virtual robot (a browser tab playing robot) is for trying things out: nothing it does is counted.
  if (!by || isVirtual(robotId)) return
  useDb()
    .prepare('INSERT INTO tallies (day, robot_id, metric, value) VALUES (?, ?, ?, ?) ON CONFLICT(day, robot_id, metric) DO UPDATE SET value = value + excluded.value')
    .run(today(at), robotId, metric, by)
}

/** Keeps the largest value of the day (the longest it stayed up). */
export function tallyMax(robotId: string, metric: string, value: number): void {
  if (isVirtual(robotId)) return
  useDb()
    .prepare('INSERT INTO tallies (day, robot_id, metric, value) VALUES (?, ?, ?, ?) ON CONFLICT(day, robot_id, metric) DO UPDATE SET value = MAX(value, excluded.value)')
    .run(today(), robotId, metric, value)
}

// Seconds (online, awake, somebody there, music) pile up between heartbeats and are written once a minute.
const pending = new Map<string, number>()
const lastBeat = new Map<string, number>()
let flushedAt = Date.now()

export function countHeartbeat(robotId: string, state: { mode?: string | null; present?: boolean | null; music?: boolean | null } | undefined): void {
  if (isVirtual(robotId)) return
  const t = Date.now()
  const before = lastBeat.get(robotId)
  lastBeat.set(robotId, t)
  // A gap longer than a few heartbeats is time it was away, not time to count.
  const seconds = before ? Math.min(10, (t - before) / 1000) : 0
  if (seconds > 0) {
    const add = (metric: string) => pending.set(`${robotId}|${metric}`, (pending.get(`${robotId}|${metric}`) ?? 0) + seconds)
    add('online_s')
    if (state?.mode && state.mode !== 'sleeping') add('awake_s')
    if (state?.present) add('present_s')
    if (state?.music) add('music_s')
  }
  if (t - flushedAt > 60_000) flushTallies()
}

export function flushTallies(): void {
  flushedAt = Date.now()
  for (const [key, value] of pending) {
    const [robotId, metric] = key.split('|') as [string, string]
    tally(robotId, metric, Math.round(value))
  }
  pending.clear()
}

/** One exchange: counted by day, by hour of the day and by what kind of thing was asked. */
export function countTalk(robotId: string, kind: string, reply: string, ms: number): void {
  tally(robotId, 'talks')
  tally(robotId, 'words', reply.trim() ? reply.trim().split(/\s+/).length : 0)
  tally(robotId, 'ms', ms)
  tally(robotId, `hour:${String(wallHour()).padStart(2, '0')}`)
  tally(robotId, `kind:${kind}`)
}

const dayList = (days: number): string[] => {
  const out: string[] = []
  const end = Date.parse(`${today()}T12:00:00Z`)
  for (let i = days - 1; i >= 0; i--) out.push(new Date(end - i * 86400_000).toISOString().slice(0, 10))
  return out
}

interface Row { day: string; metric: string; value: number }

function rows(since: string, robotId?: string): Row[] {
  return (robotId
    ? useDb().prepare('SELECT day, metric, SUM(value) AS value FROM tallies WHERE day >= ? AND robot_id = ? GROUP BY day, metric').all(since, robotId)
    : useDb().prepare('SELECT day, metric, SUM(value) AS value FROM tallies WHERE day >= ? GROUP BY day, metric').all(since)) as unknown as Row[]
}

export function totals(robotId?: string): Totals {
  flushTallies()
  const all = rows('0000', robotId)
  const sum: Record<string, number> = {}
  const talkDays = new Set<string>()
  let best = { day: '', talks: 0 }
  let night = 0
  let early = 0
  for (const r of all) {
    sum[r.metric] = r.metric === 'longest_up' ? Math.max(sum[r.metric] ?? 0, r.value) : (sum[r.metric] ?? 0) + r.value
    if (r.metric === 'talks' && r.value > 0) {
      talkDays.add(r.day)
      if (r.value > best.talks) best = { day: r.day, talks: r.value }
    }
    if (r.metric.startsWith('hour:')) {
      const h = Number(r.metric.slice(5))
      if (h < 5) night += r.value
      else if (h < 7) early += r.value
    }
  }
  // Days in a row with a conversation, ending today (or yesterday, so the morning doesn't break it).
  const list = dayList(400).reverse()
  let streak = 0
  let i = talkDays.has(list[0]!) ? 0 : 1
  while (list[i] && talkDays.has(list[i]!)) { streak += 1; i += 1 }
  let longest = 0
  let run = 0
  for (const day of [...talkDays].sort()) {
    const prev = new Date(Date.parse(`${day}T12:00:00Z`) - 86400_000).toISOString().slice(0, 10)
    run = talkDays.has(prev) ? run + 1 : 1
    longest = Math.max(longest, run)
  }
  return { sum, streak, longest, days: talkDays.size, best, night, early }
}

export function charts(days: number, robotId?: string) {
  flushTallies()
  const list = dayList(days)
  const data = rows(list[0]!, robotId)
  const by = new Map<string, Record<string, number>>(list.map((d) => [d, {}]))
  const heat = Array.from({ length: 7 }, () => Array<number>(24).fill(0))
  const kinds: Record<string, number> = {}
  for (const r of data) {
    const bag = by.get(r.day)
    if (!bag) continue
    if (r.metric.startsWith('hour:')) {
      // Monday first.
      const weekday = (new Date(`${r.day}T12:00:00Z`).getUTCDay() + 6) % 7
      heat[weekday]![Number(r.metric.slice(5))]! += r.value
    } else if (r.metric.startsWith('kind:')) kinds[r.metric.slice(5)] = (kinds[r.metric.slice(5)] ?? 0) + r.value
    else bag[r.metric] = r.value
  }
  const t = totals(robotId)
  return {
    days: list.map((day) => ({ day, ...by.get(day)! })) as ({ day: string } & Record<string, number>)[],
    heat,
    kinds: Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, n })),
    totals: t,
    badges: badgeList.map((b) => ({ ...b, got: earned(b, t), progress: Math.min(1, b.value(t) / b.goal) })),
  }
}

/** Badges earned since the last look, each reported once. */
export function newBadges(): { key: string; title: string; how: string }[] {
  const t = totals()
  const had = new Set(kvGet<string[]>('badges', []))
  const fresh = badgeList.filter((b) => earned(b, t) && !had.has(b.key))
  if (fresh.length) kvSet('badges', [...had, ...fresh.map((b) => b.key)])
  return fresh.map((b) => ({ key: b.key, title: b.title, how: b.how }))
}

export function statsCsv(days: number): string {
  const c = charts(days)
  const cols = ['talks', 'words', 'ms', 'present_s', 'awake_s', 'online_s', 'music_s', 'pats', 'knob', 'timers', 'alarms', 'reminders', 'arrivals', 'breaks', 'restarts', 'problems']
  const first = c.days.findIndex((d) => cols.some((k) => (d[k] ?? 0) > 0))
  const rows = first < 0 ? [] : c.days.slice(first)
  return [['day', ...cols].join(','), ...rows.map((d) => [d.day, ...cols.map((k) => Math.round(d[k] ?? 0))].join(','))].join('\n') + '\n'
}
