// Keeping things current: a robot's update over Wi-Fi (started by hand or by itself at night), and
// whether a newer version of this server is out.
import { appendFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CommandRecord, RobotSummary } from '../../shared/protocol'
import { stopBanter } from './banter'
import { dataDir, kvGet, kvSet, now } from './db'
import { problem, report, setUpdate, updateOf } from './diagnostics'
import { FIRMWARE_VERSION, programFiles } from './firmware'
import { firmware08, isRinging } from './notify'
import { getRobot, listRobots, queueCommand } from './robots'
import { wallHour } from './stats'

/** 1 when a is newer than b, -1 when older, 0 when the same ("0.10.0" is newer than "0.9.2"). */
export function compareVersions(a: string, b: string): number {
  const x = a.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0)
  const y = b.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0) ? 1 : -1
  return 0
}

/** What stands between this robot and the newest firmware. */
export function updateState(robot: Pick<RobotSummary, 'firmware' | 'online'>): 'current' | 'wifi' | 'cable' | 'sim' {
  const v = robot.firmware ?? ''
  if (!/^\d/.test(v)) return v ? 'sim' : 'cable'
  if (compareVersions(v, FIRMWARE_VERSION) >= 0) return 'current'
  return firmware08(robot) ? 'wifi' : 'cable'
}

/** Whether an update was started on this robot and is still under way. */
export function updateRunning(robotId: string): boolean {
  const u = updateOf(robotId)
  return Boolean(u && (u.state === 'sent' || u.state === 'fetching' || u.state === 'restarting') && Date.now() - Date.parse(u.startedAt) < 10 * 60_000)
}

export function startUpdate(robot: RobotSummary, auto = false): CommandRecord {
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: 'The robot is not switched on, so it can\'t fetch the update.' })
  if (updateState(robot) === 'cable') throw createError({ statusCode: 409, statusMessage: 'This robot\'s firmware is from before 0.8, which can\'t update itself yet. Copy the files over once by cable; after that it can.' })
  if (updateRunning(robot.id)) throw createError({ statusCode: 409, statusMessage: 'An update is already under way.' })
  kvSet(wantedKey(robot.id), null)
  // The restart would leave the other robot waiting for an answer.
  stopBanter(robot.id)
  const command = queueCommand(robot.id, { type: 'update', files: programFiles, version: FIRMWARE_VERSION }, auto ? 'system' : 'portal', auto ? 'automatic' : undefined)
  setUpdate(robot.id, { version: FIRMWARE_VERSION, from: robot.firmware, startedAt: now(), step: 0, total: programFiles.length, state: 'sent', commandId: command.id, auto })
  return command
}

/** A robot that was switched off when every robot was told to update: it does so once it is back. */
const wantedKey = (id: string) => `update-wanted:${id}`
/** Not for ever: a robot found in a drawer months later shouldn't start on something nobody remembers. */
const WANTED_MS = 14 * 86_400_000
export function updateWanted(robotId: string): boolean {
  const w = kvGet<{ version: string; at: number } | null>(wantedKey(robotId), null)
  return Boolean(w && w.version === FIRMWARE_VERSION && Date.now() - w.at < WANTED_MS)
}

export interface UpdateAsked {
  id: string
  name: string
  /** started: it is fetching. waiting: it does so when it is back. cable: too old to do it by itself. failed: it could not start. */
  how: 'started' | 'running' | 'waiting' | 'current' | 'cable' | 'failed'
  error?: string
}

/**
 * One button for the lot: every robot that is behind fetches the newest version. One that is
 * switched off is remembered. `after` holds one back for so many milliseconds (the robot that was
 * asked out loud first has to answer).
 */
export function updateEveryRobot(opts: { after?: Record<string, number> } = {}): { version: string; robots: UpdateAsked[] } {
  const robots = listRobots('paired').filter((r) => !r.virtual).map((robot): UpdateAsked => {
    const { id, name } = robot
    const state = updateState(robot)
    if (state === 'current' || state === 'sim') return { id, name, how: 'current' }
    if (state === 'cable') return { id, name, how: 'cable' }
    if (updateRunning(id)) return { id, name, how: 'running' }
    if (!robot.online) {
      kvSet(wantedKey(id), { version: FIRMWARE_VERSION, at: Date.now() })
      return { id, name, how: 'waiting' }
    }
    const go = () => startUpdate(getRobot(id))
    try {
      if (opts.after?.[id]) setTimeout(() => { try { go() } catch (error) { problem('update', error) } }, opts.after[id]).unref?.()
      else go()
      return { id, name, how: 'started' }
    } catch (error) {
      return { id, name, how: 'failed', error: error instanceof Error ? error.message : String(error) }
    }
  })
  return { version: FIRMWARE_VERSION, robots }
}

/** Robots that missed "update every robot" and are back: now it is their turn (not while they are being shown to people, or in the middle of something). */
export function tickWantedUpdates(busy: (robot: RobotSummary) => boolean): void {
  for (const robot of listRobots('paired')) {
    if (robot.virtual || !robot.online || !updateWanted(robot.id)) continue
    if (updateState(robot) !== 'wifi') {
      kvSet(wantedKey(robot.id), null)
      continue
    }
    if (!['sleeping', 'clock', 'idle'].includes(robot.state.mode ?? '') || robot.state.music || isRinging(robot.id) || busy(robot)) continue
    try {
      startUpdate(robot)
    } catch (error) {
      kvSet(wantedKey(robot.id), null)
      report('warn', `${robot.name} could not start its update`, error instanceof Error ? error.message : String(error), robot.id)
    }
  }
}

/** Robots that are behind fetch the new version in the small hours, when nobody is using them. */
export function tickAutoUpdate(): void {
  const s = getSettings().system
  if (!s.autoUpdate || wallHour() !== s.updateHour) return
  for (const robot of listRobots('paired')) {
    if (!robot.online || robot.virtual || updateState(robot) !== 'wifi') continue
    if (robot.state.music || robot.state.present || isRinging(robot.id)) continue
    if (!['sleeping', 'clock', 'idle'].includes(robot.state.mode ?? '')) continue
    // One try per version and night: a robot that can't take it shouldn't try all hour long.
    const key = `auto-update:${robot.id}`
    const tried = kvGet<{ version: string; at: number } | null>(key, null)
    if (tried && tried.version === FIRMWARE_VERSION && Date.now() - tried.at < 20 * 3600_000) continue
    kvSet(key, { version: FIRMWARE_VERSION, at: Date.now() })
    try {
      startUpdate(robot, true)
    } catch (error) {
      report('warn', `${robot.name} could not start its automatic update`, error instanceof Error ? error.message : String(error), robot.id)
    }
  }
}

// --- This server ---------------------------------------------------------------------------------

export interface Release { version: string; name: string; url: string; notes: string; publishedAt: string; checkedAt: string }
const REPO = process.env.PICO_BOT_REPO || 'carelnel/pico-bot'

export const knownRelease = () => kvGet<Release | null>('latest-release', null)

/** Asks GitHub for the newest release, at most once every twelve hours unless told to look now. */
export async function checkRelease(force = false): Promise<Release | null> {
  const known = knownRelease()
  if (!force && (!getSettings().system.checkReleases || (known && Date.now() - Date.parse(known.checkedAt) < 12 * 3600_000))) return known
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'pico-bot' }, signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
    const j = (await r.json()) as { tag_name?: string; name?: string; html_url?: string; body?: string; published_at?: string }
    if (!j.tag_name) throw new Error('no release found')
    const release: Release = { version: j.tag_name.replace(/^v/, ''), name: j.name || j.tag_name, url: j.html_url ?? '', notes: (j.body ?? '').slice(0, 3000), publishedAt: j.published_at ?? '', checkedAt: now() }
    kvSet('latest-release', release)
    return release
  } catch (error) {
    if (force) throw createError({ statusCode: 502, statusMessage: `Couldn't ask GitHub for the newest version: ${error instanceof Error ? error.message : error}` })
    return known
  }
}

/** True when the installer set up the helper that lets the portal start a server update. */
export const canSelfUpdate = () => process.env.PICO_BOT_SELF_UPDATE === '1'
const requestFile = () => join(dataDir(), 'update-requested')
const logFile = () => join(dataDir(), 'update.log')

/** Leaves a note the installer's helper picks up: it runs "pico-bot update" as root and restarts this server. */
export function requestServerUpdate(): void {
  if (!canSelfUpdate()) throw createError({ statusCode: 409, statusMessage: 'This server can\'t update itself from here. On the server, run: pico-bot update' })
  appendFileSync(logFile(), `\n--- update asked for from the portal, ${now()}\n`)
  writeFileSync(requestFile(), now())
}

/** The helper picks a request up within seconds. One still lying there after this long was never seen. */
const REQUEST_STALE_MS = 15 * 60_000

/**
 * A request nobody picked up (the helper isn't installed or isn't running) is taken back, with a
 * line in the log saying what to do. Left lying, it would start an update out of the blue the day
 * the helper does come up, long after anyone asked.
 */
export function dropStaleUpdateRequest(): boolean {
  try {
    if (Date.now() - statSync(requestFile()).mtimeMs < REQUEST_STALE_MS) return false
    rmSync(requestFile(), { force: true })
    appendFileSync(logFile(), `The update helper on the server never picked this up (${now()}). On the server, run: pico-bot update\n`)
    return true
  } catch {
    return false // no request waiting
  }
}

export function serverUpdateStatus(): { asked: boolean; log: string } {
  dropStaleUpdateRequest()
  let log = ''
  try {
    const text = readFileSync(logFile(), 'utf8')
    log = text.slice(-3000)
  } catch { /* never updated from here */ }
  return { asked: existsSync(requestFile()), log }
}
