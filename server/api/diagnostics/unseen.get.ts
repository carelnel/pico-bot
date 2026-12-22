import { unseenReports } from '../../utils/diagnostics'

export default defineEventHandler(() => ({ unseen: unseenReports() }))
