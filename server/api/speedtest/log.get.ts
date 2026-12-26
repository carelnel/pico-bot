import { speedLog } from '../../utils/speedlog'

// Every result of the last days, for the chart, and how often it tests by itself.
export default defineEventHandler((event) => {
  const days = Number(getQuery(event).days)
  return speedLog([7, 30, 90, 365].includes(days) ? days : 30)
})
