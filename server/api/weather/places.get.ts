import { geocode } from '../../utils/weather'

export default defineEventHandler((event) => {
  const q = String(getQuery(event).q ?? '').trim()
  return q.length < 2 ? [] : geocode(q)
})
