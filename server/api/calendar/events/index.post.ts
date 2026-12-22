import { z } from 'zod'
import { zonedDate } from '../../../../shared/clock'
import { parseWhen } from '../../../../shared/when'
import { addLocalEvent } from '../../../utils/calendar'
import { fromWallClock } from '../../../utils/reminders'

const body = z.object({
  say: z.string().trim().max(200).optional(),
  title: z.string().trim().max(120).optional(),
  start: z.string().optional(),
  end: z.string().optional(),
  allDay: z.boolean().optional(),
  location: z.string().trim().max(120).optional(),
})

export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'That isn\'t an event.' })
  const b = parsed.data
  if (b.say) {
    const when = parseWhen(b.say, zonedDate(timeZone()))
    if (!when) throw createError({ statusCode: 400, statusMessage: 'When? Try "lunch with Sam on Friday at 1pm".' })
    return addLocalEvent({ title: when.rest || 'Something', start: fromWallClock(when.at), allDay: when.assumedTime, source: 'portal' })
  }
  if (!b.title || !b.start || Number.isNaN(Date.parse(b.start))) throw createError({ statusCode: 400, statusMessage: 'An event needs a name and a time.' })
  return addLocalEvent({ title: b.title, start: new Date(b.start), end: b.end && !Number.isNaN(Date.parse(b.end)) ? new Date(b.end) : undefined, allDay: b.allDay, location: b.location, source: 'portal' })
})
