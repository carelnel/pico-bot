import { markReportsSeen } from '../../utils/diagnostics'

export default defineEventHandler(() => {
  markReportsSeen()
  return { ok: true }
})
