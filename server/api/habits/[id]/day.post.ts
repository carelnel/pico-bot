import { z } from 'zod'
import { answerHabit, habitView } from '../../../utils/habits'

const body = z.object({ on: z.string().regex(/^\d{4}-\d\d-\d\d$/).refine((d) => Math.abs(Date.now() - Date.parse(d)) < 60 * 86_400_000).optional(), done: z.boolean().nullable().default(true) })

// Did you do it on that day (today, without one)? null takes the answer back.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'That isn\'t a day it keeps.' })
  const habit = answerHabit(String(getRouterParam(event, 'id')), parsed.data.done, parsed.data.on)
  if (!habit) throw createError({ statusCode: 404, statusMessage: 'That habit is gone.' })
  return habitView(habit)
})
