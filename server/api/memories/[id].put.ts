import { z } from 'zod'
import { editMemory } from '../../utils/memory'

// Puts right something the robot remembered slightly wrong.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ text: z.string().trim().min(2).max(300) }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type what it should remember instead.' })
  editMemory(Number(getRouterParam(event, 'id')), parsed.data.text)
  return { ok: true }
})
