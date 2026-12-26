import { lookInBackup } from '../../utils/backup'
import { backupFrom } from '../../utils/backupFrom'

// What is in a backup, before anything is put back.
export default defineEventHandler(async (event) => lookInBackup(await backupFrom(await readBody(event))))
