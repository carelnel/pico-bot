import { removeListItem } from '../../../utils/reminders'

export default defineEventHandler((event) => {
  removeListItem(Number(getRouterParam(event, 'id')))
  return { ok: true }
})
