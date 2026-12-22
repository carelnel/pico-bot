import { removeLocalEvent } from '../../../utils/calendar'

export default defineEventHandler((event) => {
  removeLocalEvent(Number(getRouterParam(event, 'id')))
  return { ok: true }
})
