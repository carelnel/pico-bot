import { charts } from '../../utils/stats'

export default defineEventHandler((event) => {
  const q = getQuery(event)
  const days = [7, 14, 30, 90, 365].includes(Number(q.days)) ? Number(q.days) : 30
  return charts(days, q.robot ? String(q.robot) : undefined)
})
