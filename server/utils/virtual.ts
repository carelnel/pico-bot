// The virtual robot: a robot that lives in a browser tab (the portal's "Virtual robot" page) instead
// of on a desk. It is paired like any other and uses the very same robot routes (/api/device/*), so
// what it does is what a real one would do. This file only keeps track of which robots are virtual:
//   - so that they are left out of the counts (Stats), the health watch (Diagnostics), the update
//     prompts and what other systems are told about who is at the desk;
//   - and so that the portal can hand the page the robot's id and secret, which a real robot makes
//     up itself and keeps in its own storage.
import { createHash, randomBytes } from 'node:crypto'
import { VIRTUAL_NAME } from '../../shared/protocol'
import { robotSections } from '../../shared/robotSettings'
import { kvGet, kvSet, now, useDb } from './db'
import { copySettings } from './settings'

interface Kept { secret: string; createdAt: string }
const key = (id: string) => `virtual:${id}`

let known: Set<string> | null = null
let knownAt = 0

/** The ids of the virtual robots (there is normally one, or none). Looked up afresh every few seconds, so a restored backup or a removed robot needs no special care. */
export function virtualIds(): Set<string> {
  if (!known || Date.now() - knownAt > 5000) {
    knownAt = Date.now()
    const rows = useDb().prepare("SELECT k.key AS key FROM kv k WHERE k.key LIKE 'virtual:%' AND EXISTS (SELECT 1 FROM robots r WHERE 'virtual:' || r.id = k.key)").all() as { key: string }[]
    known = new Set(rows.map((r) => r.key.slice('virtual:'.length)))
  }
  return known
}

export const isVirtual = (robotId: string | null | undefined): boolean => Boolean(robotId) && virtualIds().has(robotId!)

/** Call when a virtual robot was made or removed: the list is read afresh at once. */
export function forgetVirtualList(): void {
  known = null
}

/** For SQL that counts things across all robots: `AND ${exceptVirtual('robot_id')}`. The ids are made here, from hex digits only. */
export function exceptVirtual(column: string): string {
  const ids = [...virtualIds()].filter((id) => /^[a-z0-9-]+$/.test(id))
  return ids.length ? `(${column} IS NULL OR ${column} NOT IN (${ids.map((id) => `'${id}'`).join(', ')}))` : '1 = 1'
}

export interface VirtualIdentity { id: string; secret: string }

/** The virtual robot's id and secret, if one has been made. */
export function virtualIdentity(): VirtualIdentity | null {
  const id = [...virtualIds()][0]
  if (!id) return null
  const kept = kvGet<Kept | null>(key(id), null)
  return kept?.secret ? { id, secret: kept.secret } : null
}

/**
 * Makes the virtual robot (or returns the one there is): a paired robot whose secret this server
 * keeps, so that any browser signed in to the portal can be its body. Nothing is typed to pair it;
 * being in the portal is the proof a pairing code gives for a real one.
 */
export function ensureVirtual(firmware: string): VirtualIdentity {
  const have = virtualIdentity()
  if (have) return have
  const id = `virtual-${randomBytes(3).toString('hex')}`
  const secret = randomBytes(24).toString('hex')
  const t = now()
  useDb()
    .prepare("INSERT INTO robots (id, name, board, firmware, ip, mac, status, secret_hash, pair_code, capabilities, first_seen, last_seen, paired_at) VALUES (?, ?, 'virtual', ?, NULL, NULL, 'paired', ?, NULL, '{}', ?, NULL, ?)")
    .run(id, VIRTUAL_NAME, firmware, createHash('sha256').update(secret).digest('hex'), t, t)
  kvSet(key(id), { secret, createdAt: t } satisfies Kept)
  forgetVirtualList()
  // The first time it looks and sounds like the robot on the desk; from then on its settings are its own.
  const real = useDb().prepare("SELECT id FROM robots WHERE status = 'paired' AND id != ? ORDER BY paired_at LIMIT 1").get(id) as { id: string } | undefined
  if (real) copySettings(real.id, id, robotSections)
  return { id, secret }
}

// One body at a time. Two tabs (or a phone and a computer) checking in as the same robot would each
// get half of what it is asked to do, so the page that started last is the robot and the others stop.
const sessions = new Map<string, string>()

export function startVirtualSession(id: string): string {
  const session = randomBytes(8).toString('hex')
  sessions.set(id, session)
  return session
}

/** Whether this check-in comes from the page that is the robot's body now. After a server restart the first to check in is. */
export function virtualSessionOk(id: string, session: string | undefined): boolean {
  const now = sessions.get(id)
  if (!now) {
    if (session) sessions.set(id, session)
    return true
  }
  return session === now
}
