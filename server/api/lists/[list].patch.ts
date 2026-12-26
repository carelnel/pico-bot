import { z } from 'zod'
import { ListError, renameList } from '../../utils/lists'

// Gives one of your own lists another name.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(60) }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the list a name.' })
  try {
    return renameList(getRouterParam(event, 'list')!, parsed.data.name)
  } catch (error) {
    if (error instanceof ListError) throw createError({ statusCode: 409, statusMessage: error.message })
    throw error
  }
})
