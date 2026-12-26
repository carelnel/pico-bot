import { z } from 'zod'
import { habitText } from '../../../shared/habits'
import { editHabit, habitView } from '../../utils/habits'

const body = z.object({ text: z.string().trim().min(3).max(80), days: z.array(z.number().int().min(0).max(6)).min(1).max(7), at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), paused: z.boolean() }).partial()

export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say what it is, and pick at least one day.' })
  const { text, days, ...rest } = parsed.data
  const habit = editHabit(String(getRouterParam(event, 'id')), { ...rest, ...(text && { text: habitText(text) }), ...(days && { days: [...new Set(days)].sort() }) })
  if (!habit) throw createError({ statusCode: 404, statusMessage: 'That habit is gone.' })
  return habitView(habit)
})
