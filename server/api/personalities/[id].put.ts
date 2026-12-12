import { z } from 'zod'
import { savePersonality } from '../../utils/personality'

const body = z.object({ source: z.string().min(1).max(40_000) })

export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Send the personality file as "source".' })
  return savePersonality(getRouterParam(event, 'id')!, parsed.data.source)
})
