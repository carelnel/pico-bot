import { z } from 'zod'
import { renamePicture } from '../../utils/pictures'

export default defineEventHandler(async (event) => {
  const body = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'A picture needs a name of at most 40 letters.' })
  return renamePicture(getRouterParam(event, 'id')!, body.data.name)
})
