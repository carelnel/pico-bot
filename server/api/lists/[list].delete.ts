import { isList, isOwnList, wipeList } from '../../utils/lists'
import { listItems, removeListItem } from '../../utils/reminders'

// Empties a list; with ?done=1 only clears what's ticked off, and with ?list=1 deletes one of your own lists.
export default defineEventHandler((event) => {
  const list = getRouterParam(event, 'list')!
  if (!isList(list)) throw createError({ statusCode: 404, statusMessage: 'There is no such list.' })
  const query = getQuery(event)
  if (query.done === '1') {
    const done = listItems(list, true).filter((i) => i.done)
    for (const i of done) removeListItem(i.id)
    return { removed: done.length }
  }
  if (query.list === '1' && !isOwnList(list)) throw createError({ statusCode: 409, statusMessage: 'The shopping and to-do lists are always there. They can only be emptied.' })
  return { removed: wipeList(list, query.list === '1') }
})
