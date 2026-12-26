import { z } from 'zod'
import { splitItems } from '../../../shared/commands'
import { isList } from '../../utils/lists'
import { addListItems } from '../../utils/reminders'

const body = z.object({ text: z.string().trim().min(1).max(300) })

// Adds to a list. "Milk, eggs and bread" becomes three things on the shopping list; on the others only a comma splits.
export default defineEventHandler(async (event) => {
  const list = getRouterParam(event, 'list')!
  const parsed = body.safeParse(await readBody(event))
  if (!isList(list) || !parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type something to add.' })
  return addListItems(list, list === 'shopping' ? splitItems(parsed.data.text) : list === 'todo' ? [parsed.data.text] : parsed.data.text.split(','))
})
