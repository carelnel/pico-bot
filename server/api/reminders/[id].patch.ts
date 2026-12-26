import { z } from 'zod'
import { addReminder, editReminder, getReminder, updateReminder } from '../../utils/reminders'

const body = z.object({
  text: z.string().trim().max(200).optional(),
  at: z.string().optional(),
  /** The day and time as the robots' clocks show them, whatever time zone the browser is in. */
  wall: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).refine((w) => !Number.isNaN(new Date(w).getTime())).optional(),
  repeat: z.enum(['', 'daily', 'weekdays', 'weekends', 'weekly']).optional(),
  /** Push it back by this many minutes from now. */
  snoozeMinutes: z.number().min(1).max(24 * 60).optional(),
})

export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, 'id'))
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success || !getReminder(id)) throw createError({ statusCode: 404, statusMessage: 'That reminder is gone.' })
  const { text, at, wall, repeat, snoozeMinutes } = parsed.data
  if (wall) {
    const changed = editReminder(id, { text, wall: new Date(wall), repeat })
    if (!changed) throw createError({ statusCode: 400, statusMessage: 'That moment has already passed. Pick a later one.' })
    return changed
  }
  // Snoozing one that repeats ("every day at 8") rings once more in a while; the series stays at 8.
  const series = getReminder(id)!
  if (snoozeMinutes && series.repeat && series.status === 'pending') {
    return addReminder({ robotId: series.robotId, kind: series.kind, text: text ?? series.text, dueAt: new Date(Date.now() + snoozeMinutes * 60_000), source: 'portal' })
  }
  const dueAt = snoozeMinutes ? new Date(Date.now() + snoozeMinutes * 60_000) : at && !Number.isNaN(Date.parse(at)) ? new Date(at) : undefined
  return updateReminder(id, { text, dueAt, repeat })
})
