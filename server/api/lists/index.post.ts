import { z } from 'zod'
import { ListError, makeList, unwipeList } from '../../utils/lists'

const body = z.union([z.object({ name: z.string().trim().min(1).max(60) }), z.object({ undo: z.literal(true) })])

// Makes a list with a name of your own, or brings back the last one that was emptied or deleted.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the list a name.' })
  try {
    if ('undo' in parsed.data) {
      const list = unwipeList()
      if (!list) throw new ListError('There is no list to bring back.')
      return list
    }
    const { list, made } = makeList(parsed.data.name)
    if (!made) throw new ListError(`You have a list called ${list.name} already.`)
    return list
  } catch (error) {
    if (error instanceof ListError) throw createError({ statusCode: 409, statusMessage: error.message })
    throw error
  }
})
