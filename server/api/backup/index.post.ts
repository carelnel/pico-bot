import { openBackup, restoreBackup } from '../../utils/backup'

export default defineEventHandler(async (event) => restoreBackup(openBackup(await readBody(event))))
