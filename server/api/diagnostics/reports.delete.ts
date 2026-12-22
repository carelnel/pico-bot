import { clearReports } from '../../utils/diagnostics'

export default defineEventHandler(() => {
  clearReports()
  return { ok: true }
})
