import { removePicture } from '../../utils/pictures'

export default defineEventHandler((event) => {
  removePicture(getRouterParam(event, 'id')!)
  return { ok: true }
})
