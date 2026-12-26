import { z } from 'zod'
import { hideUnclear } from '../../utils/why'

// Takes one of them off the list.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ hide: z.string().trim().min(1).max(500) }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Which sentence?' })
  hideUnclear(parsed.data.hide)
  return { ok: true }
})
