import { statsCsv } from '../../utils/stats'

// The daily counts as a spreadsheet.
export default defineEventHandler((event) => {
  setHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="pico-bot-stats-${new Date().toISOString().slice(0, 10)}.csv"`)
  return statsCsv(365)
})
