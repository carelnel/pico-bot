import { z } from 'zod'
import { addDevice } from '../../../utils/phone'

const body = z.object({
  name: z.string().trim().min(1).max(60),
  endpoint: z.string().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
})

// A browser that wants notifications: where its maker delivers them, and the keys to encrypt with.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'That is not a browser\'s notification address.' })
  return { id: addDevice(parsed.data, parsed.data.name) }
})
