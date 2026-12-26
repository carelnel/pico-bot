import { openBackup, readBackupFile } from './backup'
import { readCopy } from './copies'

/** The backup a request means: one on this server (`file`), one of the copies (`copy`), or sent along (`data`). */
export async function backupFrom(body: { file?: unknown; copy?: unknown; data?: unknown; password?: unknown } | null | undefined): Promise<unknown> {
  const password = typeof body?.password === 'string' ? body.password : ''
  if (typeof body?.file === 'string') return JSON.parse(readBackupFile(body.file))
  if (typeof body?.copy === 'string') {
    const { data, lock } = await readCopy(body.copy)
    return openBackup(data, password || lock)
  }
  return openBackup(body?.data, password)
}
