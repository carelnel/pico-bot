import { z } from 'zod'
import { forgetThing } from '../../utils/games'

// Forgets something the robot learned in a game of twenty questions.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ name: z.string().min(1).max(80) }).safeParse(await readBody(event))
  if (!parsed.success || !forgetThing(parsed.data.name)) throw createError({ statusCode: 404, statusMessage: 'It doesn\'t know that one.' })
  return { ok: true }
})
