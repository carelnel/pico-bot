import { conversations, getRobot } from '../../../utils/robots'

export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id')!
  getRobot(id)
  return conversations(id, 50)
})
