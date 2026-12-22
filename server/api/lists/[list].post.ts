import { z } from 'zod'
import { splitItems } from '../../../shared/commands'
import { addListItems, listNames } from '../../utils/reminders'

const body = z.object({ text: z.string().trim().min(1).max(300) })

// Adds to the shopping or to-do list. "milk, eggs and bread" becomes three things on the shopping list.
export default defineEventHandler(async (event) => {
  const list = getRouterParam(event, 'list')!
  const parsed = body.safeParse(await readBody(event))
  if (!(list in listNames) || !parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type something to add.' })
  return addListItems(list, list === 'shopping' ? splitItems(parsed.data.text) : [parsed.data.text])
})
