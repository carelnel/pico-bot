import { z } from 'zod'
import { phoneInfo, setNtfy } from '../../utils/phone'

const body = z.object({
  on: z.boolean().optional(),
  server: z.string().max(200).optional(),
  token: z.string().max(200).optional(),
  address: z.string().max(200).optional(),
  newTopic: z.boolean().optional(),
})

export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'That didn\'t look right.' })
  setNtfy(parsed.data)
  return phoneInfo()
})
