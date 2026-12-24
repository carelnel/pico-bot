import { z } from 'zod'
import { testAway } from '../../utils/away'

export default defineEventHandler(async (event) => {
  const body = z.object({ url: z.string().max(200) }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'Which address?' })
  return testAway(body.data.url)
})
