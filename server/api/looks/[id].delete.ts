import { removeLook } from '../../utils/looks'

export default defineEventHandler((event) => {
  removeLook(getRouterParam(event, 'id')!)
  return { ok: true }
})
