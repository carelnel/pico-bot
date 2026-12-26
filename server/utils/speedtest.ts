// The internet speed test: one at a time, measured here on the server (so it is the line the server
// is on that gets measured, wherever the robot is), shown live on the robot's face and in the portal,
// and said out loud by the robot when it is done.
import type { ExpressionKey } from '../../shared/face'
import type { SpeedResult, SpeedState } from '../../shared/speedtest'
import { speedLine, speedWords } from '../../shared/speedtest'
import { speechify } from '../../shared/personality'
import { baseVars, line, personalityFor, voiceFor } from './character'
import { kvGet, kvSet } from './db'
import { FIRMWARE_VERSION } from './firmware'
import { findServers, measureDownload, measurePing, measureUpload } from './ndt7'
import { getRobot, holdCommand, queueCommand } from './robots'
import { settingsFor } from './settings'
import { logSpeed } from './speedlog'
import { setCommandAudio, speechForRobot } from './speech'

const HISTORY = 'speedtest:history'
const AGREED = 'speedtest:agreed'
/** Measurement Lab allows 40 tests a day from one connection; this stays well under. */
const DAILY_LIMIT = 20
/** How long the test waits for the robot to show its dial (it has to finish talking and check in first). */
const ROBOT_WAIT_MS = 12_000

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export type StartRefusal = 'setup' | 'busy' | 'limit'

const idle = (): Omit<SpeedState, 'agreed' | 'history'> => ({ running: false, phase: 'done', mbps: 0, progress: 0, down: null, up: null, ping: null, place: '', error: '' })
let now = idle()
const watchers = new Set<(text: string) => void>()
let robotCame: (() => void) | null = null

export const speedHistory = (): SpeedResult[] => kvGet<SpeedResult[]>(HISTORY, [])
export const speedAgreed = (): boolean => kvGet<boolean>(AGREED, false)
export const agreeToSpeedTests = (yes: boolean): void => kvSet(AGREED, yes)

export function speedState(): SpeedState {
  return { ...now, agreed: speedAgreed(), history: speedHistory() }
}

function tell(patch: Partial<typeof now>) {
  now = { ...now, ...patch }
  const text = speedLine(now) + '\n'
  for (const w of watchers) w(text)
}

/** The lines a robot reads while it shows the dial: how things stand now, then every change until the test is over. */
export async function* speedLines(): AsyncGenerator<string> {
  if (!now.running) {
    yield 'fail\n'
    return
  }
  const waiting: string[] = [speedLine(now) + '\n']
  let wake: (() => void) | null = null
  const watcher = (text: string) => {
    waiting.push(text)
    wake?.()
  }
  watchers.add(watcher)
  robotCame?.()
  try {
    while (true) {
      while (waiting.length) {
        const text = waiting.shift()!
        yield text
        if (/^(done|fail)/.test(text)) return
      }
      // A line at least every second, so the robot can tell a quiet moment from a lost connection.
      await new Promise<void>((resolve) => {
        const nudge = setTimeout(() => {
          waiting.push(speedLine(now) + '\n')
          resolve()
        }, 1000)
        wake = () => {
          clearTimeout(nudge)
          resolve()
        }
      })
      wake = null
    }
  } finally {
    watchers.delete(watcher)
  }
}

/** How this result compares with the usual one: said differently when it is well below. */
function slowerThanUsual(result: SpeedResult, earlier: SpeedResult[]): boolean {
  const downs = earlier.slice(0, 10).map((r) => r.down).sort((a, b) => a - b)
  return downs.length >= 3 && result.down < downs[Math.floor(downs.length / 2)]! * 0.6
}

async function say(robotId: string, key: string, vars: Record<string, string>, expression: ExpressionKey) {
  if (settingsFor(robotId).sound.muted) return
  const p = await personalityFor(robotId)
  const text = speechify(await line(p, key, { ...baseVars(p, robotId), ...vars })).text
  if (!text) return
  const command = queueCommand(robotId, { type: 'say', text: text.slice(0, 1000), expression, chest: expression === 'sad' ? 'sad' : 'happy' }, 'system')
  // Not handed to the robot before its voice is made.
  const release = holdCommand(command.id)
  try {
    const clip = await speechForRobot(text, await voiceFor(robotId)).catch(() => null)
    if (clip) setCommandAudio(command.id, clip)
  } finally {
    release()
  }
}

async function run(robotId: string | null, announce: boolean, auto: boolean) {
  // (A robot that was removed a moment ago must not leave the test "running" for ever.)
  let robot: ReturnType<typeof getRobot> | null = null
  try {
    robot = robotId ? getRobot(robotId) : null
  } catch { /* gone: the test runs without a face to show it on */ }
  const shows = Boolean(robot?.online && robot.capabilities.speedtest)
  try {
    if (robot && shows) {
      // The robot opens its dial and asks for the lines above; the test starts when it has, so it sees all of it.
      const came = new Promise<void>((resolve) => {
        robotCame = resolve
      })
      queueCommand(robot.id, { type: 'speedtest' }, 'system')
      await Promise.race([came, new Promise((resolve) => setTimeout(resolve, ROBOT_WAIT_MS))])
      robotCame = null
    }
    tell({ phase: 'finding' })
    const servers = await findServers(FIRMWARE_VERSION)
    let failure: unknown = null
    for (const server of servers.slice(0, 3)) {
      try {
        // The ping first, with a moment for it to be read off the dial.
        tell({ phase: 'ping', mbps: 0, progress: 0, ping: null, place: server.place })
        const [knock] = await Promise.all([measurePing(server.download), pause(700)])
        tell({ ping: knock })
        if (knock !== null) await pause(1500)
        tell({ phase: 'download', mbps: 0, progress: 0 })
        const down = await measureDownload(server.download, (s) => tell({ mbps: s.mbps, progress: s.progress }))
        // What the test server measured on its side of the connection is the better figure.
        const ping = down.ping ?? knock
        tell({ phase: 'upload', mbps: 0, progress: 0, down: down.mbps, ping })
        const up = await measureUpload(server.upload, (s) => tell({ mbps: s.mbps, progress: s.progress }))
        const result: SpeedResult = { at: new Date().toISOString(), down: down.mbps, up: up.mbps, ping, place: server.place, robotId }
        const earlier = speedHistory()
        kvSet(HISTORY, [result, ...earlier].slice(0, 30))
        logSpeed(result, auto)
        tell({ running: false, phase: 'done', up: up.mbps, mbps: 0, progress: 1 })
        if (robot && announce) {
          const slow = slowerThanUsual(result, earlier)
          const said = result.ping === null ? '' : `${Math.max(1, Math.round(result.ping))} milliseconds`
          // A moment for the result to sit on its face before it starts talking.
          setTimeout(() => void say(robot.id, slow ? 'speedtest_slow' : said ? 'speedtest_done' : 'speedtest_done_plain', { down: speedWords(result.down), up: speedWords(result.up), ping: said }, slow ? 'sad' : 'happy').catch((error) => console.error('[speedtest]', error)), 1200)
        }
        return
      } catch (error) {
        failure = error    // that test server didn't work out: the next nearest one, then
      }
    }
    throw failure
  } catch (error) {
    console.error('[speedtest]', error)
    if (auto) logSpeed(null, auto)
    tell({ running: false, phase: 'failed', mbps: 0, error: error instanceof Error ? error.message : 'The speed test did not work.' })
    if (robot && announce) void say(robot.id, 'speedtest_failed', {}, 'sad').catch(() => {})
  } finally {
    robotCame = null
  }
}

/** Starts a test, shown on this robot's face when one is named. `announce`: the robot says the result. `auto`: it runs by itself, on the schedule. */
export function startSpeedTest(robotId: string | null, announce = true, auto = false): { ok: true } | { ok: false; why: StartRefusal } {
  if (!speedAgreed()) return { ok: false, why: 'setup' }
  if (now.running) return { ok: false, why: 'busy' }
  const dayAgo = Date.now() - 24 * 3600_000
  if (speedHistory().filter((r) => new Date(r.at).getTime() > dayAgo).length >= DAILY_LIMIT) return { ok: false, why: 'limit' }
  now = { ...idle(), running: true, phase: 'waiting' }
  void run(robotId, announce, auto)
  return { ok: true }
}
