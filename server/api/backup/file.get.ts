import { readBackupFile } from '../../utils/backup'

export default defineEventHandler((event) => {
  const name = String(getQuery(event).name ?? '')
  const text = readBackupFile(name)
  setHeader(event, 'content-type', 'application/json')
  setHeader(event, 'content-disposition', `attachment; filename="${name}"`)
  return text
})
