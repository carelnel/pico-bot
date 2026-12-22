import { commandHistory, getRobot } from '../../../utils/robots'

export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id')!
  getRobot(id)
  const { limit, before, fidgets, find } = getQuery(event)
  return commandHistory(id, Math.min(Number(limit) || 50, 200), before ? Number(before) : undefined, fidgets === '1', typeof find === 'string' ? find.trim().slice(0, 80) : '')
})
