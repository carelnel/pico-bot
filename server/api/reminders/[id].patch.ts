import { z } from 'zod'
import { getReminder, updateReminder } from '../../utils/reminders'

const body = z.object({
  text: z.string().trim().max(200).optional(),
  at: z.string().optional(),
  repeat: z.enum(['', 'daily', 'weekdays', 'weekends', 'weekly']).optional(),
  /** Push it back by this many minutes from now. */
  snoozeMinutes: z.number().min(1).max(24 * 60).optional(),
})

export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, 'id'))
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success || !getReminder(id)) throw createError({ statusCode: 404, statusMessage: 'That reminder is gone.' })
  const { text, at, repeat, snoozeMinutes } = parsed.data
  const dueAt = snoozeMinutes ? new Date(Date.now() + snoozeMinutes * 60_000) : at && !Number.isNaN(Date.parse(at)) ? new Date(at) : undefined
  return updateReminder(id, { text, dueAt, repeat })
})
