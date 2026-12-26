import { z } from 'zod'
import type { Place } from '../../shared/backup'

const text = (max: number) => z.string().trim().max(max).default('')
const schema = z.object({ kind: z.enum(['smb', 'webdav', 'folder']), address: text(500), share: text(80), folder: text(300), user: text(200), password: z.string().max(300).default(''), lock: z.string().max(200).optional() })

/** A place as typed. Without `lock` it stays what it was. */
export function placeBody(body: unknown): Omit<Place, 'lock'> & { lock?: string } {
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say where the copies should go.' })
  return parsed.data
}
