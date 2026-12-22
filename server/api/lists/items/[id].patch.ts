import { z } from 'zod'
import { setListItem } from '../../../utils/reminders'

export default defineEventHandler(async (event) => {
  const parsed = z.object({ done: z.boolean() }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Done or not done?' })
  setListItem(Number(getRouterParam(event, 'id')), parsed.data.done)
  return { ok: true }
})
