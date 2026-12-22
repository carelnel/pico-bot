import { samples } from '../../utils/diagnostics'

export default defineEventHandler((event) => {
  const q = getQuery(event)
  const hours = Math.max(1, Math.min(336, Number(q.hours) || 24))
  return samples(String(q.robot ?? ''), hours)
})
