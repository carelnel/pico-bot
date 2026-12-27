// Everything that makes this server yours, in one file: robots (so they stay paired), settings,
// reminders, lists, notes, your calendar, and the personalities you wrote. History is left out.

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BackupLook, BackupPart } from '../../shared/backup'
import { backupParts } from '../../shared/backup'
import { remember } from './changes'
import { memoryReplaced } from './memory'
import { adoptOverrides, adoptOwnAi, dataDir, parseJson, useDb } from './db'

const tables = ['robots', 'settings', 'robot_settings', 'kv', 'reminders', 'list_items', 'memories', 'local_events'] as const
// Sign-ins, passwords and your phones stay behind: a backup opened on another machine shouldn't be signed in to your Spotify.
const privateKv = (key: string) => key.startsWith('portal-') || key.startsWith('phone-') || key.startsWith('home-') || key === 'spotify-speaker' || key === 'spotify-tokens' || key === 'spotify-pkce'

export interface Backup {
  app: 'pico-bot'
  version: string
  madeAt: string
  tables: Record<string, Record<string, unknown>[]>
  personalities: Record<string, string>
}

export function makeBackup(version: string): Backup {
  const db = useDb()
  const out: Backup = { app: 'pico-bot', version, madeAt: new Date().toISOString(), tables: {}, personalities: {} }
  for (const table of tables) {
    const rows = db.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[]
    out.tables[table] = table === 'kv' ? rows.filter((r) => !privateKv(String(r.key))) : rows
  }
  const dir = join(dataDir(), 'personalities')
  if (existsSync(dir)) for (const name of readdirSync(dir)) if (/^[\w-]+\.md$/.test(name)) out.personalities[name] = readFileSync(join(dir, name), 'utf8')
  return out
}

const partOf: Record<(typeof tables)[number], BackupPart> = { robots: 'robots', settings: 'settings', robot_settings: 'settings', kv: 'rest', reminders: 'reminders', list_items: 'lists', memories: 'memories', local_events: 'calendar' }

/** Some of a part is kept outside its own table: the names of your lists belong with what is on them. */
function kvPart(key: string): BackupPart {
  if (key === 'habits') return 'reminders'
  if (key === 'lists') return 'lists'
  if (key === 'birthdays') return 'memories'
  return key.startsWith('room:') ? 'robots' : 'rest'
}

function checked(data: unknown): Partial<Backup> & Pick<Backup, 'tables'> {
  const backup = data as Partial<Backup>
  if (!backup || backup.app !== 'pico-bot' || typeof backup.tables !== 'object' || !backup.tables) throw createError({ statusCode: 400, statusMessage: 'That file is not a Pico-Bot backup.' })
  if (!Array.isArray(backup.tables.settings)) throw createError({ statusCode: 400, statusMessage: 'That backup has no settings in it.' })
  return backup as Partial<Backup> & Pick<Backup, 'tables'>
}

/** What is in a backup, part by part, to choose from before anything is replaced. */
export function lookInBackup(data: unknown): BackupLook {
  const backup = checked(data)
  const rows = (table: string) => (Array.isArray(backup.tables[table]) ? backup.tables[table]! : [])
  const kept = parseJson<unknown>(rows('kv').find((r) => r?.key === 'habits')?.value as string | undefined, [])
  const habits = Array.isArray(kept) ? kept.length : 0
  const counts: Record<BackupPart, number> = {
    settings: rows('settings').length, robots: rows('robots').filter((r) => r?.status === 'paired').length,
    reminders: rows('reminders').filter((r) => r?.status === 'pending').length + habits, lists: rows('list_items').length, memories: rows('memories').length, calendar: rows('local_events').length,
    personalities: Object.keys(backup.personalities ?? {}).length, rest: rows('kv').filter((r) => kvPart(String(r?.key)) === 'rest').length,
  }
  return { version: String(backup.version ?? ''), madeAt: String(backup.madeAt ?? ''), parts: backupParts.map((p) => ({ key: p.key, count: counts[p.key] })) }
}

/** Puts a backup back, or only some parts of it. What is there now of those parts is replaced; history and sign-ins are kept. */
export function restoreBackup(data: unknown, parts?: readonly BackupPart[]): { rows: number; personalities: number } {
  const backup = checked(data)
  const wants = (part: BackupPart) => !parts || parts.includes(part)
  return remember(() => putBack(backup, wants), { what: parts && !wants('robots') ? 'Settings from a backup' : 'A backup was put back' })
}

function putBack(backup: ReturnType<typeof checked>, wants: (part: BackupPart) => boolean): { rows: number; personalities: number } {
  // (Memory adds its own columns the first time it is used: they have to be there for the backup's to go in.)
  memoryReplaced()
  const db = useDb()
  let count = 0
  const robotIds = () => (db.prepare('SELECT id FROM robots').all() as { id: string }[]).map((r) => r.id)
  const before = robotIds()
  const insert = (table: string, columns: string[], row: Record<string, unknown>) => {
    const use = columns.filter((c) => c in row)
    if (!use.length) return
    const values = use.map((c) => {
      const v = row[c]
      return v === null || typeof v === 'number' || typeof v === 'string' ? v : JSON.stringify(v)
    })
    const update = table === 'robots' ? ` ON CONFLICT(id) DO UPDATE SET ${use.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}` : ''
    db.prepare(`INSERT ${update ? '' : 'OR REPLACE '}INTO ${table} (${use.join(', ')}) VALUES (${use.map(() => '?').join(', ')})${update}`).run(...values)
    count++
  }
  db.exec('BEGIN')
  try {
    let known: string[] = []
    for (const table of tables) {
      if (table !== 'robots' && !known.length) known = robotIds()
      const rows = backup.tables[table]
      if (!Array.isArray(rows)) continue
      const all = table === 'kv' || wants(partOf[table])
      // A robot that comes back brings its own settings along, also when nobody else's are touched.
      const returning = table === 'robot_settings' && !all && wants('robots')
      if (!all && !returning) continue
      // Only columns this version knows: a backup from an older (or newer) version still goes in.
      const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
      const mine = (key: string) => !privateKv(key) && wants(kvPart(key))
      if (table === 'kv') {
        for (const { key } of db.prepare('SELECT key FROM kv').all() as { key: string }[]) if (mine(key)) db.prepare('DELETE FROM kv WHERE key = ?').run(key)
      } else if (table === 'robots') {
        // Robots in the backup are updated in place, so their history stays; the others go.
        const keep = rows.map((r) => String((r as Record<string, unknown>).id))
        for (const id of before) if (!keep.includes(id)) db.prepare('DELETE FROM robots WHERE id = ?').run(id)
      } else if (all) db.exec(`DELETE FROM ${table}`)
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue
        if (table === 'kv' && !mine(String((row as Record<string, unknown>).key))) continue
        let use = row as Record<string, unknown>
        if (returning && before.includes(String(use.robot_id))) continue
        // Something of a robot that isn't here (the robots themselves were not put back).
        if (table !== 'robots' && !wants('robots') && use.robot_id && !known.includes(String(use.robot_id))) {
          if (table === 'robot_settings') continue
          use = { ...use, robot_id: null }
        }
        insert(table, columns, use)
      }
    }
    // A backup from before 0.16 has the robots' exceptions with the robots themselves.
    if (!Array.isArray(backup.tables.robot_settings) && wants('settings')) {
      db.exec('DELETE FROM robot_settings')
      if (!wants('robots')) {
        for (const r of backup.tables.robots ?? []) db.prepare('UPDATE robots SET overrides = ? WHERE id = ?').run(String(r.overrides ?? '{}'), String(r.id))
      }
      adoptOverrides(db)
    }
    // One from before 0.21 may have an AI server of your own under OpenAI.
    if (wants('settings')) adoptOwnAi(db)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw createError({ statusCode: 400, statusMessage: `That backup could not be put back: ${(error as Error).message}` })
  }
  memoryReplaced()
  let personalities = 0
  const dir = join(dataDir(), 'personalities')
  for (const [name, text] of wants('personalities') ? Object.entries(backup.personalities ?? {}) : []) {
    if (!/^[\w-]+\.md$/.test(name) || typeof text !== 'string' || text.length > 200_000) continue
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name), text)
    personalities++
  }
  return { rows: count, personalities }
}

// --- a backup locked with a password ----------------------------------------------------------------
// A backup holds your AI key and lets robots in. On somebody else's computer it is better locked.

interface Locked { app: 'pico-bot'; locked: 1; version: string; madeAt: string; salt: string; iv: string; tag: string; data: string }
const isLocked = (data: unknown): data is Locked => Boolean(data) && (data as Locked).app === 'pico-bot' && (data as Locked).locked === 1

export function lockBackup(text: string, password: string): string {
  const [salt, iv] = [randomBytes(16), randomBytes(12)]
  const cipher = createCipheriv('aes-256-gcm', scryptSync(password, salt, 32), iv)
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  const { version, madeAt } = JSON.parse(text) as Backup
  const out: Locked = { app: 'pico-bot', locked: 1, version, madeAt, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }
  return JSON.stringify(out)
}

/** The backup inside, unlocked when it was locked. A status of 423 means: ask for the password. */
export function openBackup(data: unknown, password = ''): unknown {
  if (!isLocked(data)) return data
  if (!password) throw createError({ statusCode: 423, statusMessage: 'This backup is locked. Type the password it was locked with.' })
  try {
    const plain = createDecipheriv('aes-256-gcm', scryptSync(password, Buffer.from(data.salt, 'base64'), 32), Buffer.from(data.iv, 'base64'), { authTagLength: 16 })
    plain.setAuthTag(Buffer.from(data.tag, 'base64'))
    return JSON.parse(Buffer.concat([plain.update(Buffer.from(data.data, 'base64')), plain.final()]).toString('utf8'))
  } catch {
    throw createError({ statusCode: 423, statusMessage: 'That is not the password this backup was locked with.' })
  }
}

// --- a backup a day ------------------------------------------------------------------------------

const backupDir = () => join(dataDir(), 'backups')
/** What a day's backup is called, here and at the place copies go to. */
export const backupName = /^pico-bot-\d{4}-\d{2}-\d{2}\.json$/

export function listBackups(): { name: string; bytes: number; madeAt: string }[] {
  if (!existsSync(backupDir())) return []
  return readdirSync(backupDir())
    .filter((n) => backupName.test(n))
    .sort()
    .reverse()
    .map((name) => {
      const st = statSync(join(backupDir(), name))
      return { name, bytes: st.size, madeAt: st.mtime.toISOString() }
    })
}

export function readBackupFile(name: string): string {
  if (!backupName.test(name) || !existsSync(join(backupDir(), name))) throw createError({ statusCode: 404, statusMessage: 'There is no such backup.' })
  return readFileSync(join(backupDir(), name), 'utf8')
}

/** Writes today's backup if there isn't one yet, and drops the oldest beyond the number to keep. */
export function tickAutoBackup(force = false): string | null {
  const s = getSettings().system
  if (!s.autoBackup && !force) return null
  const name = `pico-bot-${new Date().toISOString().slice(0, 10)}.json`
  mkdirSync(backupDir(), { recursive: true })
  if (existsSync(join(backupDir(), name)) && !force) return null
  writeFileSync(join(backupDir(), name), JSON.stringify(makeBackup(useRuntimeConfig().public.version as string)), { mode: 0o600 })
  for (const old of listBackups().slice(s.keepBackups)) unlinkSync(join(backupDir(), old.name))
  return name
}
