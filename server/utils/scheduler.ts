// The server's clock: once a second it checks for reminders, alarms and timers that have come due,
// and every quarter minute for everything slower (meetings, the weather, quirks, focus sessions).
import { alarmMusic } from './music'
import { spokenDuration, spokenTime } from '../../shared/commands'
import { speechify } from '../../shared/personality'
import { baseVars, line, personalityFor } from './character'
import { tickBirthdays, tickBriefing, tickWakeLight, tickCountdown, tickFocus, tickMeetings, tickWeather } from './day'
import { alert, tickRinging, tickSound } from './notify'
import { tickQuirks } from './quirks'
import type { Reminder } from './reminders'
import { takeDue, toWallClock } from './reminders'
import { listRobots } from './robots'

let timer: ReturnType<typeof setInterval> | undefined
let ticks = 0
let busy = false

/** Says one reminder, alarm or timer that has come due. */
export async function fire(r: Reminder): Promise<void> {
  const robots = r.robotId ? [r.robotId] : listRobots('paired').map((x) => x.id)
  // A reminder the server slept through (it was off) still gets said, as long as it isn't ancient.
  const late = Date.now() - Date.parse(r.dueAt)
  if (late > 12 * 3600_000) return
  for (const robotId of robots) {
    const p = await personalityFor(robotId)
    const vars = { ...baseVars(p, robotId), what: r.text, time: spokenTime(toWallClock(new Date(r.dueAt))), duration: spokenDuration(r.seconds ?? 0) }
    if (r.kind === 'timer') {
      const text = speechify(await line(p, r.text ? 'timer_named_done' : 'timer_done', vars)).text || 'Your timer is done!'
      await alert({ kind: 'timer', text, scroll: r.text ? `${r.text} done` : 'Timer done', expression: 'surprised', chest: 'timer', gesture: 'flap', robotId, ring: true })
    } else if (r.kind === 'alarm') {
      const wakeWithMusic = Boolean(getSettings().music.alarm)
      const text = speechify(await line(p, 'alarm_due', vars)).text
      await alert({ kind: 'alarm', text: r.text ? `${text} ${r.text.replace(/^./, (c) => c.toUpperCase())}.` : text, scroll: r.text || 'Alarm', expression: 'excited', chest: 'alarm', gesture: 'flap', robotId, ring: !wakeWithMusic })
      // Music instead of ringing: it starts once the robot has said its piece, and plays until someone stops it.
      if (wakeWithMusic) setTimeout(() => {
          // No music after all (no player on, the station is down): ring the ordinary way, so the alarm still wakes someone.
          void alarmMusic(robotId).catch(() => alert({ kind: 'alarm', text, scroll: r.text || 'Alarm', expression: 'excited', chest: 'alarm', gesture: 'flap', robotId, ring: true }))
        }, 9000)
    } else {
      const text = speechify(await line(p, 'reminder_due', vars)).text
      await alert({ kind: 'reminder', text, scroll: r.text || 'Reminder', expression: 'happy', chest: 'notification', gesture: 'wave', robotId })
    }
  }
}

async function tick(): Promise<void> {
  if (busy) return
  busy = true
  ticks += 1
  try {
    for (const r of takeDue()) await fire(r).catch((error) => console.error('[reminder]', error))
    await tickRinging()
    if (ticks % 5 === 0) {
      await tickSound()
      tickWakeLight()
      await tickBirthdays()
      await tickFocus()
      tickCountdown()
    }
    if (ticks % 15 === 0) {
      await tickMeetings()
      await tickBriefing()
      await tickQuirks()
    }
    if (ticks % 600 === 30) await tickWeather()
  } catch (error) {
    console.error('[scheduler]', error)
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
