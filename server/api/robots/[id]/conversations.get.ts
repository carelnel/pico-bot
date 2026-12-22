import { conversations, getRobot } from '../../../utils/robots'

export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id')!
  getRobot(id)
  const { find } = getQuery(event)
  return conversations(id, 50, typeof find === 'string' ? find.trim().slice(0, 80) : '')
})
