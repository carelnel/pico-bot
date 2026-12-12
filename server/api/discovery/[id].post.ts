import { z } from 'zod'
import { pair } from '../../utils/robots'

const body = z.object({ code: z.string().regex(/^\d{4}$/, 'The code is 4 digits'), name: z.string().max(40).optional() })

export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Not valid' })
  return pair(getRouterParam(event, 'id')!, parsed.data.code, parsed.data.name)
})
