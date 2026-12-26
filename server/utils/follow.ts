// Which robot something is told on: the one that sees you, when robots have a presence sensor, and
// otherwise the one used last.
import type { RobotSummary } from '../../shared/protocol'
import type { AlertKind } from '../../shared/settings'
import { deliveryFor } from '../../shared/settings'
import { demoForId, demoHolds } from './demo'
import { isNight, isRinging, soundNow } from './notify'
import { robotsToTell } from './robots'
import { getSettings, settingsFor } from './settings'

/** Its sensor is on, and says that somebody is there. */
export const seesSomebody = (robot: RobotSummary): boolean => robot.online && robot.state.present === true && settingsFor(robot.id).presence.enabled

/**
 * Where something for the house, or for the robot it was set on, goes off: on the robots that see
 * somebody, when any does. Null: nothing changes. A robot that sees you but is on do not disturb
 * still gets it, and keeps it for afterwards, rather than have an empty room be told.
 */
export function whoSeesYou(kind: AlertKind, own: string | null = null): string[] | null {
  if (!getSettings().day.followMe) return null
  const seers = robotsToTell().filter(seesSomebody).filter((r) => {
    const settings = settingsFor(r.id)
    return deliveryFor(settings.sound, kind, isNight(settings)) !== 'drop'
  }).map((r) => r.id)
  if (!seers.length) return null
  // It was set on a robot that sees somebody itself: then that is the one.
  return own && seers.includes(own) ? [own] : seers
}

/** Whether something this robot is told to say now would really be said or shown. */
export function willTell(robot: RobotSummary, kind: AlertKind): boolean {
  const settings = settingsFor(robot.id)
  return robot.online && ['speak', 'soft', 'visual'].includes(deliveryFor(settings.sound, kind, isNight(settings))) && !demoHolds(robot, kind, false, settings)
}

/** The one robot to bring something of yours up by itself: where somebody is, or else the one that was used last. */
export function teller(robots: RobotSummary[], hidden: 'memory' | 'reminders'): RobotSummary | undefined {
  return robots.filter((r) => {
    const s = settingsFor(r.id)
    // Not to an empty chair, not in front of an audience, not in the middle of something.
    if (s.presence.enabled && s.presence.quietWhenAway && r.state.present === false) return false
    return willTell(r, 'reminder') && soundNow(s).mode !== 'dnd' && !demoForId(r.id).hide[hidden] && !isRinging(r.id) && ['idle', 'clock', undefined, null].includes(r.state.mode)
  }).sort((a, b) => Number(Boolean(b.state.present)) - Number(Boolean(a.state.present)) || (b.lastActive ?? '').localeCompare(a.lastActive ?? ''))[0]
}
