import { clearList, listItems, listNames, removeListItem } from '../../utils/reminders'

// Empties a list, or with ?done=1 only clears what's ticked off.
export default defineEventHandler((event) => {
  const list = getRouterParam(event, 'list')!
  if (!(list in listNames)) throw createError({ statusCode: 404, statusMessage: 'There is no such list.' })
  if (getQuery(event).done === '1') {
    const done = listItems(list, true).filter((i) => i.done)
    for (const i of done) removeListItem(i.id)
    return { removed: done.length }
  }
  return { removed: clearList(list) }
})
