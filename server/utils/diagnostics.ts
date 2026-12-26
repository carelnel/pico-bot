// How the robots (and this server) are doing: a health sample every few minutes, a list of things
// that went wrong, the robot's own files when the portal asks for them, and how an update is going.
import { statfsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { NearbyNetwork, RobotState, RobotSummary } from '../../shared/protocol'
import { dataDir, kvGet, kvSet, now, useDb } from './db'
import { tally, tallyMax } from './stats'
import { fireHook } from './hooks'
import { spokeAfter } from './robots'

export type Level = 'crash' | 'error' | 'warn' | 'info'
export interface Report { id: number; robotId: string | null; source: 'robot' | 'server'; level: Level; title: string; detail: string | null; seen: boolean; createdAt: string }

const recent = new Map<string, number>()

/** Notes something worth knowing later. The same thing again within ten minutes is not noted twice, unless `again` says it was asked for. */
export function report(level: Level, title: string, detail?: string | null, robotId?: string | null, source: 'robot' | 'server' = robotId ? 'robot' : 'server', again = false): void {
  const key = `${robotId ?? ''}|${level}|${title}`
  const last = recent.get(key)
  if (!again && last && Date.now() - last < 600_000) return
  if (recent.size > 300) for (const [k, at] of recent) if (Date.now() - at >= 600_000) recent.delete(k)
  recent.set(key, Date.now())
  try {
    const db = useDb()
    db.prepare('INSERT INTO reports (robot_id, source, level, title, detail, seen, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(robotId ?? null, source, level, title.slice(0, 160), detail ? detail.slice(0, 6000) : null, level === 'info' ? 1 : 0, now())
    db.prepare('DELETE FROM reports WHERE id NOT IN (SELECT id FROM reports ORDER BY id DESC LIMIT 400)').run()
    if (robotId && level !== 'info') tally(robotId, 'problems')
    if (level !== 'info') void fireHook('problem', null, { level, title, robotId: robotId ?? null })
  } catch (error) {
    console.error('[report]', error)
  }
}

/** For the server's own mishaps: written to the log as before, and kept for the Diagnostics page. */
export function problem(where: string, error: unknown): void {
  console.error(`[${where}]`, error)
  const text = error instanceof Error ? error.message : String(error)
  report('error', `${where}: ${text}`.slice(0, 160), error instanceof Error ? error.stack ?? null : null, null, 'server')
}

interface ReportRow { id: number; robot_id: string | null; source: 'robot' | 'server'; level: Level; title: string; detail: string | null; seen: number; created_at: string }

export function listReports(limit = 100, robotId?: string): Report[] {
  const rows = (robotId
    ? useDb().prepare('SELECT * FROM reports WHERE robot_id = ? ORDER BY id DESC LIMIT ?').all(robotId, limit)
    : useDb().prepare('SELECT * FROM reports ORDER BY id DESC LIMIT ?').all(limit)) as unknown as ReportRow[]
  return rows.map((r) => ({ id: r.id, robotId: r.robot_id, source: r.source, level: r.level, title: r.title, detail: r.detail, seen: Boolean(r.seen), createdAt: r.created_at }))
}

export const unseenReports = (): number => (useDb().prepare('SELECT COUNT(*) AS n FROM reports WHERE seen = 0').get() as { n: number }).n
export const markReportsSeen = (): void => void useDb().prepare('UPDATE reports SET seen = 1 WHERE seen = 0').run()
export const clearReports = (): void => void useDb().prepare('DELETE FROM reports').run()

// --- Health samples ---------------------------------------------------------------------------

const SAMPLE_MS = 5 * 60_000
interface Beat { at: number; sampledAt: number; late: number; lag: number; uptime: number | null }
const beats = new Map<string, Beat>()

const resetWords: Record<string, string> = {
  power: 'it was plugged in',
  button: 'its reset button was pressed',
  soft: 'it restarted itself (an update, new pins, or after an error)',
  watchdog: 'it froze and its watchdog restarted it',
  brownout: 'its power dipped too low',
  deepsleep: 'it woke from deep sleep',
}
export const resetReason = (cause?: string | null) => (cause && resetWords[cause]) || 'reason unknown'

/** Called on every heartbeat: notices restarts and late heartbeats, and keeps a sample every five minutes. */
export function onHealth(robot: RobotSummary, state: RobotState | undefined, pollMs: number): void {
  if (!state) return
  const t = Date.now()
  const b = beats.get(robot.id) ?? { at: t, sampledAt: 0, late: 0, lag: 0, uptime: null }
  // A robot that was being talked to, or was speaking, does not check in for the length of it: its
  // one processor is busy with the sound. Only a gap that nothing explains is a late check-in (and
  // says something about its Wi-Fi). A story of eight scenes used to count as eight.
  const busy = spokeAfter(robot.id, b.at) || (robot.lastActive ? Date.parse(robot.lastActive) > b.at + 1000 : false)
  if (b.at !== t && t - b.at > pollMs * 3 && t - b.at < 120_000 && !busy) b.late += 1
  b.at = t
  b.lag = Math.max(b.lag, state.lag ?? 0)
  const uptime = state.uptime ?? null
  const before = b.uptime ?? (typeof robot.state.uptime === 'number' ? robot.state.uptime : null)
  if (uptime !== null && before !== null && uptime + 30 < before) {
    // Its clock started again: it restarted since the last heartbeat.
    const cause = state.resetCause ?? null
    const bad = cause === 'watchdog' || cause === 'brownout'
    report(bad ? 'warn' : 'info', `${robot.name} restarted: ${resetReason(cause)}`, `It had been running for ${Math.round(before / 60)} minutes.`, robot.id)
    tally(robot.id, 'restarts')
  }
  if (uptime !== null) tallyMax(robot.id, 'longest_up', uptime)
  b.uptime = uptime
  if (t - b.sampledAt >= SAMPLE_MS) {
    const db = useDb()
    db.prepare('INSERT INTO health (robot_id, at, memory, rssi, storage, temp, lag, late) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(robot.id, now(), state.freeMemory ?? null, state.rssi ?? null, state.storageFree ?? null, state.temp ?? null, b.lag || null, b.late)
    // Two weeks at one every five minutes.
    db.prepare('DELETE FROM health WHERE robot_id = ? AND id NOT IN (SELECT id FROM health WHERE robot_id = ? ORDER BY id DESC LIMIT 4100)').run(robot.id, robot.id)
    b.sampledAt = t
    b.late = 0
    b.lag = 0
    if (typeof state.freeMemory === 'number' && state.freeMemory < 60_000) report('warn', `${robot.name} is low on memory`, `${Math.round(state.freeMemory / 1024)} KB free. It may restart by itself; a restart clears it.`, robot.id)
    if (typeof state.rssi === 'number' && state.rssi < -82) report('warn', `${robot.name} has weak Wi-Fi`, `Signal ${state.rssi} dBm. Speech may stutter or time out. Moving it or the router closer helps.`, robot.id)
    if (typeof state.storageFree === 'number' && state.storageFree < 150_000) report('warn', `${robot.name}'s storage is nearly full`, `${Math.round(state.storageFree / 1024)} KB left, which may be too little for an update.`, robot.id)
  }
  beats.set(robot.id, b)
}

export interface Sample { at: string; memory: number | null; rssi: number | null; storage: number | null; temp: number | null; lag: number | null; late: number }

export function samples(robotId: string, hours: number): Sample[] {
  const since = new Date(Date.now() - hours * 3600_000).toISOString()
  const rows = useDb().prepare('SELECT at, memory, rssi, storage, temp, lag, late FROM health WHERE robot_id = ? AND at >= ? ORDER BY id').all(robotId, since) as unknown as Sample[]
  // At most about 300 points: a week is drawn from every seventh sample.
  const step = Math.max(1, Math.ceil(rows.length / 300))
  return rows.filter((_, i) => i % step === 0 || i === rows.length - 1)
}

export { signalWords } from '../../shared/signal'

// --- The robot's own files ----------------------------------------------------------------------

export interface RobotFiles { at: string; free: number | null; total: number | null; files: { name: string; size: number }[] }
export interface RobotFile { at: string; name: string; size: number; text: string; cut: boolean }
const fileLists = new Map<string, RobotFiles>()
const fileTexts = new Map<string, RobotFile>()

export const setRobotFiles = (robotId: string, files: RobotFiles) => void fileLists.set(robotId, files)
export const robotFiles = (robotId: string) => fileLists.get(robotId) ?? null
export const setRobotFile = (robotId: string, file: RobotFile) => void fileTexts.set(`${robotId}|${file.name}`, file)
export const robotFile = (robotId: string, name: string) => fileTexts.get(`${robotId}|${name}`) ?? null

// The Wi-Fi networks a robot heard around it, newest list only and not kept over a restart.
export interface RobotNetworks { at: string; nets: NearbyNetwork[] }
const networkLists = new Map<string, RobotNetworks>()
export const setRobotNetworks = (robotId: string, nets: RobotNetworks) => void networkLists.set(robotId, nets)
export const robotNetworks = (robotId: string) => networkLists.get(robotId) ?? null

/** Passwords and the pairing secret never reach the portal, even if a robot forgot to hide them. */
export function hideSecrets(text: string): string {
  return text
    .replace(/((?:password|secret|WIFI_PASSWORD|token|key)["']?\s*[:=]\s*)(["'])(?:\\.|(?!\2).)*\2/gi, '$1$2(hidden)$2')
}

// --- Updates over Wi-Fi --------------------------------------------------------------------------

export interface UpdateProgress { version: string; from: string | null; startedAt: string; step: number; total: number; commandId?: number; state: 'sent' | 'fetching' | 'restarting' | 'done' | 'failed'; error?: string; auto?: boolean; finishedAt?: string }

export const updateOf = (robotId: string) => kvGet<UpdateProgress | null>(`update:${robotId}`, null)
export const setUpdate = (robotId: string, u: UpdateProgress | null) => kvSet(`update:${robotId}`, u)

/** On every heartbeat: an update that was under way is done once the robot reports the new version. */
export function checkUpdate(robot: RobotSummary, firmware?: string | null): void {
  const u = updateOf(robot.id)
  if (!u || u.state === 'done' || u.state === 'failed') return
  if (firmware && firmware === u.version && u.state !== 'sent') {
    setUpdate(robot.id, { ...u, state: 'done', step: u.total, finishedAt: now() })
    report('info', `${robot.name} updated to ${u.version}`, u.from ? `From ${u.from}.` : null, robot.id)
  } else if (Date.now() - Date.parse(u.startedAt) > 15 * 60_000) {
    setUpdate(robot.id, { ...u, state: 'failed', error: 'It didn\'t come back with the new version within 15 minutes.', finishedAt: now() })
    report('error', `${robot.name}'s update to ${u.version} didn't finish`, 'It still runs the old version. Try again from its page; if it keeps failing, copy the files over by cable (Build & flash).', robot.id)
  }
}

// --- This server ---------------------------------------------------------------------------------

export function serverInfo() {
  let dbBytes = 0
  let diskFree: number | null = null
  try {
    dbBytes = statSync(join(dataDir(), 'pico-bot.db')).size
    const fs = statfsSync(dataDir())
    diskFree = Number(fs.bavail) * Number(fs.bsize)
  } catch { /* not there yet */ }
  const m = process.memoryUsage()
  return { node: process.version, platform: `${process.platform} ${process.arch}`, uptime: Math.round(process.uptime()), memory: m.rss, dbBytes, diskFree, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
}
