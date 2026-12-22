import { z } from 'zod'
import { addMemory } from '../../utils/reminders'

// Something for the robot to remember about you ("my sister's birthday is the fourth of May").
export default defineEventHandler(async (event) => {
  const parsed = z.object({ text: z.string().trim().min(2).max(300) }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type something to remember.' })
  return addMemory(parsed.data.text)
})
