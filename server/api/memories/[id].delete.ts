import { removeMemory } from '../../utils/reminders'

export default defineEventHandler((event) => {
  removeMemory(Number(getRouterParam(event, 'id')))
  return { ok: true }
})
