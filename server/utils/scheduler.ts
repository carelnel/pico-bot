// The server's clock: once a second it checks for reminders, alarms and timers that have come due,
// and every quarter minute for everything slower (meetings, the weather, quirks, focus sessions).
import { alarmMusic, tickMusic, tickNowPlaying } from './music'
import { spokenDuration, spokenTime } from '../../shared/commands'
import { speechify } from '../../shared/personality'
import { baseVars, line, personalityFor } from './character'
import { tickDates } from './dates'
import { tickBriefing, tickWakeLight, tickCountdown, tickFocus, tickMeetings, tickWeather } from './day'
import { whoSeesYou } from './follow'
import { tickHabits } from './habits'
import { tickHome } from './home'
import { alert, noteMissed, tickRinging, tickSound } from './notify'
import type { PhoneNote } from './phone'
import { kindLabel, tellPhone } from './phone'
import { tickLooks } from './looks'
import { tickQuirks } from './quirks'
import type { Reminder } from './reminders'
import { takeDue, toWallClock } from './reminders'
import { getRobot, robotsToTell } from './robots'
import { clockFigures, zonedDate } from '../../shared/clock'
import { sketches } from '../../shared/sketch'
import { tickAutoBackup } from './backup'
import { tickCopies } from './copies'
import { tickSpeedTests } from './speedlog'
import { tickBadges, tickCrashTold, tickLamp, tickOnline, tickRecap } from './care'
import { problem } from './diagnostics'
import { performing } from './perform'
import { settingsFor, timeZone } from './settings'
import { tally } from './stats'
import { tickRoutines } from './routines'
import { tickTickers } from './ticker'
import { checkRelease, dropStaleUpdateRequest, tickAutoUpdate, tickWantedUpdates } from './updates'
import { anyDemo, madeInDemo, tickDemo } from './demo'

let timer: ReturnType<typeof setInterval> | undefined
let ticks = 0
let busy = false

/** Says one reminder, alarm or timer that has come due. */
export async function fire(r: Reminder): Promise<void> {
  // One that was set on the robot in the browser, whose page has since been closed, is said by the others.
  let own: ReturnType<typeof getRobot> | null = null
  try {
    own = r.robotId ? getRobot(r.robotId) : null
  } catch { /* removed */ }
  let robots = r.robotId && !(own?.virtual && !own.online) ? [r.robotId] : robotsToTell().map((x) => x.id)
  // A reminder follows you: it goes off on the robot that sees you, and on no other. A timer also rings
  // where it was set (the oven is there). An alarm stays where it is: it is for waking you.
  const seeing = r.kind === 'alarm' || (own && madeInDemo(own, r.createdAt)) ? null : whoSeesYou(r.kind, r.robotId)
  if (seeing) robots = r.kind === 'timer' ? [...new Set([...robots, ...seeing])] : seeing
  // A reminder the server slept through (it was off) still gets said, as long as it isn't ancient.
  const late = Date.now() - Date.parse(r.dueAt)
  if (late > 12 * 3600_000) {
    // Too old to say out loud, but not to be lost: it shows under what was missed. (A timer that old is no use.)
    if (r.kind !== 'timer') noteMissed(r.robotId, r.kind, r.text ? `${r.kind === 'alarm' ? 'An alarm' : 'A reminder'}: ${r.text}` : r.kind === 'alarm' ? 'An alarm' : 'A reminder')
    return
  }
  // The same on your phone, once, however many robots say it.
  const group = `reminder-${r.id}-${r.dueAt}`
  const phone: Omit<PhoneNote, 'kind'> = {
    key: group,
    title: r.text ? kindLabel(r.kind) : kindLabel(r.kind) === 'Timer' ? 'Your timer is done' : `Your ${r.kind} for ${spokenTime(toWallClock(new Date(r.dueAt)))}`,
    body: r.kind === 'timer' && r.text ? `${r.text.replace(/^./, (c) => c.toUpperCase())} is done.` : r.text.replace(/^./, (c) => c.toUpperCase()),
    actions: r.kind === 'timer' ? [] : [{ title: `Again in ${getSettings().day.snoozeMinutes} minutes`, url: `/api/reminders/${r.id}/snooze` }],
  }
  // Nobody to say it (no robot paired, or only the one in a browser, with its page closed): kept for "what did I miss?".
  if (!robots.length) {
    tellPhone({ kind: r.kind, ...phone })
    if (r.kind !== 'timer') noteMissed(null, r.kind, r.text ? `${r.kind === 'alarm' ? 'An alarm' : 'A reminder'}: ${r.text}` : r.kind === 'alarm' ? 'An alarm' : 'A reminder')
    return
  }
  // One for the whole house rings on every robot, and stops on all of them when one is tapped.
  for (const robotId of robots) {
    tally(robotId, `${r.kind}s`)
    // Set a moment ago for the people watching ("remind me in a minute to clap"): that one may ring.
    const demoSafe = madeInDemo(getRobot(robotId), r.createdAt)
    const p = await personalityFor(robotId)
    const vars = { ...baseVars(p, robotId), what: r.text, time: spokenTime(toWallClock(new Date(r.dueAt))), duration: spokenDuration(r.seconds ?? 0) }
    if (r.kind === 'timer') {
      const text = speechify(await line(p, r.text ? 'timer_named_done' : 'timer_done', vars)).text || 'Your timer is done!'
      await alert({ kind: 'timer', text, scroll: r.text ? `${r.text} done` : 'Timer done', expression: 'surprised', chest: 'timer', gesture: 'flap', robotId, ring: true, group, phone })
    } else if (r.kind === 'alarm') {
      const wakeWithMusic = Boolean(getSettings().music.alarm)
      const text = speechify(await line(p, 'alarm_due', vars)).text
      const card = sketches.alarm(clockFigures(toWallClock(new Date(r.dueAt)), settingsFor(robotId).clock.hour24).replace(/ .*/, ''), r.text)
      await alert({ kind: 'alarm', text: r.text ? `${text} ${r.text.replace(/^./, (c) => c.toUpperCase())}.` : text, scroll: r.text || 'Alarm', expression: 'excited', chest: 'alarm', card, gesture: 'flap', robotId, ring: !wakeWithMusic, group, demoSafe, phone })
      // Music instead of ringing: it starts once the robot has said its piece, and plays until someone stops it.
      if (wakeWithMusic) setTimeout(() => {
          // No music after all (no player on, the station is down): ring the ordinary way, so the alarm still wakes someone.
          void alarmMusic(robotId).catch(() => alert({ kind: 'alarm', text, scroll: r.text || 'Alarm', expression: 'excited', chest: 'alarm', card, gesture: 'flap', robotId, ring: true, group, phone: false }))
        }, 9000)
    } else {
      const text = speechify(await line(p, 'reminder_due', vars)).text
      await alert({ kind: 'reminder', text, scroll: r.text || 'Reminder', expression: 'happy', chest: 'notification', gesture: 'wave', robotId, demoSafe, phone })
    }
  }
}

async function tick(): Promise<void> {
  if (busy) return
  busy = true
  ticks += 1
  try {
    for (const r of takeDue()) await fire(r).catch((error) => problem('reminder', error))
    await tickRinging()
    tickMusic()
    tickTickers()
    // (Not waited for: Spotify can take its time, and a timer can't.)
    void tickNowPlaying().catch((error) => problem('now playing', error))
    if (ticks % 5 === 0) {
      tickDemo()
      await tickSound()
      tickWakeLight()
      tickLooks()
      await tickDates()
      await tickHabits()
      await tickFocus()
      tickCountdown()
    }
    if (ticks % 15 === 0) {
      tickOnline()
      tickLamp()
      tickHome()
      await tickCrashTold()
      await tickMeetings()
      await tickBriefing()
      await tickRoutines()
      await tickQuirks()
      // Not while people are watching, and not in the middle of a story.
      if (!anyDemo()) tickWantedUpdates((robot) => performing(robot.id))
    }
    if (ticks % 600 === 30) await tickWeather()
    if (ticks % 60 === 50) tickSpeedTests()
    if (ticks % 300 === 45) {
      const wall = zonedDate(timeZone())
      // Not in the middle of a demo: an update restarts the robot (and one of the server, the server).
      if (!anyDemo()) tickAutoUpdate()
      dropStaleUpdateRequest()
      tickAutoBackup()
      tickCopies()
      await tickBadges()
      await tickRecap(wall.getHours(), wall.getDay())
      void checkRelease().catch(() => null)
    }
  } catch (error) {
    problem('scheduler', error)
  } finally {
    busy = false
  }
}

export function startScheduler(): void {
  if (timer) return
  timer = setInterval(() => void tick(), 1000)
  timer.unref?.()
}

export function stopScheduler(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}
