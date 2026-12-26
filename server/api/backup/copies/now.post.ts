import { tickAutoBackup } from '../../../utils/backup'
import { copyNow } from '../../../utils/copies'

export default defineEventHandler(async () => {
  tickAutoBackup(true)
  return copyNow()
})
