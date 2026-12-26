import { z } from 'zod'
import { backupPartKeys } from '../../../shared/backup'
import { restoreBackup } from '../../utils/backup'
import { backupFrom } from '../../utils/backupFrom'

// Puts the chosen parts of a backup back.
export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const parts = z.array(z.enum(backupPartKeys)).min(1).safeParse(body?.parts)
  if (!parts.success) throw createError({ statusCode: 400, statusMessage: 'Choose what to put back.' })
  return restoreBackup(await backupFrom(body), parts.data)
})
