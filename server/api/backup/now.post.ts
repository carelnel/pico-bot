import { tickAutoBackup } from '../../utils/backup'

export default defineEventHandler(() => ({ name: tickAutoBackup(true) }))
