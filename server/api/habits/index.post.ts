import { z } from 'zod'
import { habitText } from '../../../shared/habits'
import { addHabit, habitView } from '../../utils/habits'

const body = z.object({ text: z.string().trim().min(3).max(80), days: z.array(z.number().int().min(0).max(6)).min(1).max(7), at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })

// A new habit: what follows "Did you ...?", its days, and when to ask.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say what it is, and pick at least one day.' })
  const habit = addHabit({ text: habitText(parsed.data.text), days: [...new Set(parsed.data.days)].sort(), at: parsed.data.at })
  if (!habit) throw createError({ statusCode: 400, statusMessage: 'That\'s as many habits as it can keep. Take one off first.' })
  return habitView(habit)
})
