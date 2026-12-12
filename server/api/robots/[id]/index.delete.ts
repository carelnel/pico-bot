import { removeRobot } from '../../../utils/robots'

export default defineEventHandler((event) => {
  removeRobot(getRouterParam(event, 'id')!)
  return { ok: true }
})
