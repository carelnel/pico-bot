import { z } from 'zod'
import { removeSong } from '../../../utils/musicFiles'

// Takes a song away again that was added on the Music page. Other files in the folder are left alone.
export default defineEventHandler(async (event) => {
  const body = z.object({ file: z.string().min(1).max(600) }).safeParse(await readBody(event))
  if (!body.success || !(await removeSong(body.data.file))) throw createError({ statusCode: 404, statusMessage: 'That song wasn\'t added here, so it can\'t be removed here.' })
  return { ok: true }
})
