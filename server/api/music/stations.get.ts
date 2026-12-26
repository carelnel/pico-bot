import { findStations } from '../../utils/stations'

// Radio stations by name, for the Music page: ?q=classic fm
export default defineEventHandler((event) => {
  const q = String(getQuery(event).q ?? '').trim().slice(0, 80)
  return q.length < 2 ? [] : findStations(q)
})
