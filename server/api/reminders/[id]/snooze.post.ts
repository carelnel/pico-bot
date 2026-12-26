import { stopMusic } from '../../../utils/music'
import { acknowledge } from '../../../utils/notify'
import { addReminder, getReminder, updateReminder } from '../../../utils/reminders'
import { robotsToTell } from '../../../utils/robots'

// "Later" on a notification: once more after the snooze time, and quiet until then.
export default defineEventHandler(async (event) => {
  const r = getReminder(Number(getRouterParam(event, 'id')))
  if (!r) throw createError({ statusCode: 404, statusMessage: 'That reminder is gone.' })
  if (r.kind === 'alarm') {
    for (const robot of robotsToTell()) {
      if (r.robotId && r.robotId !== robot.id) continue
      acknowledge(robot.id)
      await stopMusic(robot.id)
    }
  }
  const dueAt = new Date(Date.now() + getSettings().day.snoozeMinutes * 60_000)
  // One that repeats rings once more by itself; the series stays at its own time.
  if (r.repeat && r.status === 'pending') return addReminder({ robotId: r.robotId, kind: r.kind, text: r.text, dueAt, source: 'portal' })
  return updateReminder(r.id, { dueAt })
})
