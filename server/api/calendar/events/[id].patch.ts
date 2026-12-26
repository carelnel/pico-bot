import { z } from 'zod'
import { editLocalEvent } from '../../../utils/calendar'
import { fromWallClock } from '../../../utils/reminders'

const body = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  location: z.string().trim().max(120).optional(),
  /** The day and the time on the robots' own clock. Without a time it is for the whole day. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal('')),
})

// Changes something in the robot's own calendar: what it is called, where and when.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'An event needs a name and a day.' })
  const { title, location, date, time } = parsed.data
  const wall = new Date(`${date}T${time || '00:00'}:00`)
  if (Number.isNaN(wall.getTime())) throw createError({ statusCode: 400, statusMessage: 'That day doesn\'t exist.' })
  const result = await editLocalEvent(Number(getRouterParam(event, 'id')), { title, location, start: fromWallClock(wall), allDay: !time })
  if (!result) throw createError({ statusCode: 404, statusMessage: 'That event is gone.' })
  return { ok: true, result }
})
