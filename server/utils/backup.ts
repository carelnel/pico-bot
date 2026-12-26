// Everything that makes this server yours, in one file: robots (so they stay paired), settings,
// reminders, lists, notes, your calendar, and the personalities you wrote. History is left out.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { memoryReplaced } from './memory'
import { adoptOverrides, dataDir, useDb } from './db'

const tables = ['robots', 'settings', 'robot_settings', 'kv', 'reminders', 'list_items', 'memories', 'local_events'] as const
// Sign-ins and passwords stay behind: a backup opened on another machine shouldn't be signed in to your Spotify.
const privateKv = (key: string) => key.startsWith('portal-') || key === 'spotify-tokens' || key === 'spotify-pkce'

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

/** Puts a backup back. What is there now is replaced; history and sign-ins are kept. */
export function restoreBackup(data: unknown): { rows: number; personalities: number } {
  const backup = data as Partial<Backup>
  if (!backup || backup.app !== 'pico-bot' || typeof backup.tables !== 'object' || !backup.tables) throw createError({ statusCode: 400, statusMessage: 'That file is not a Pico-Bot backup.' })
  if (!Array.isArray(backup.tables.settings)) throw createError({ statusCode: 400, statusMessage: 'That backup has no settings in it.' })
  // (Memory adds its own columns the first time it is used: they have to be there for the backup's to go in.)
  memoryReplaced()
  const db = useDb()
  let count = 0
  db.exec('BEGIN')
  try {
    for (const table of tables) {
      const rows = backup.tables[table]
      if (!Array.isArray(rows)) continue
      // Only columns this version knows: a backup from an older (or newer) version still goes in.
      const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
      if (table === 'kv') db.prepare("DELETE FROM kv WHERE key NOT LIKE 'portal-%' AND key NOT IN ('spotify-tokens', 'spotify-pkce')").run()
      else if (table === 'robots') {
        // Robots in the backup are updated in place, so their history stays; the others go.
        const keep = rows.map((r) => String((r as Record<string, unknown>).id))
        for (const { id } of db.prepare('SELECT id FROM robots').all() as { id: string }[]) if (!keep.includes(id)) db.prepare('DELETE FROM robots WHERE id = ?').run(id)
      } else db.exec(`DELETE FROM ${table}`)
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue
        if (table === 'kv' && privateKv(String((row as Record<string, unknown>).key))) continue
        const use = columns.filter((c) => c in row)
        if (!use.length) continue
        const values = use.map((c) => {
          const v = (row as Record<string, unknown>)[c]
          return v === null || typeof v === 'number' || typeof v === 'string' ? v : JSON.stringify(v)
        })
        const update = table === 'robots' ? ` ON CONFLICT(id) DO UPDATE SET ${use.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}` : ''
        db.prepare(`INSERT ${update ? '' : 'OR REPLACE '}INTO ${table} (${use.join(', ')}) VALUES (${use.map(() => '?').join(', ')})${update}`).run(...values)
        count++
      }
    }
    // A backup from before 0.16 has the robots' exceptions with the robots themselves.
    if (!Array.isArray(backup.tables.robot_settings)) {
      db.exec('DELETE FROM robot_settings')
      adoptOverrides(db)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw createError({ statusCode: 400, statusMessage: `That backup could not be put back: ${(error as Error).message}` })
  }
  memoryReplaced()
  let personalities = 0
  const dir = join(dataDir(), 'personalities')
  for (const [name, text] of Object.entries(backup.personalities ?? {})) {
    if (!/^[\w-]+\.md$/.test(name) || typeof text !== 'string' || text.length > 200_000) continue
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name), text)
    personalities++
  }
  return { rows: count, personalities }
}

// --- a backup a day ------------------------------------------------------------------------------

const backupDir = () => join(dataDir(), 'backups')

export function listBackups(): { name: string; bytes: number; madeAt: string }[] {
  if (!existsSync(backupDir())) return []
  return readdirSync(backupDir())
    .filter((n) => /^pico-bot-\d{4}-\d{2}-\d{2}\.json$/.test(n))
    .sort()
    .reverse()
    .map((name) => {
      const st = statSync(join(backupDir(), name))
      return { name, bytes: st.size, madeAt: st.mtime.toISOString() }
    })
}

export function readBackupFile(name: string): string {
  if (!/^pico-bot-\d{4}-\d{2}-\d{2}\.json$/.test(name) || !existsSync(join(backupDir(), name))) throw createError({ statusCode: 404, statusMessage: 'There is no such backup.' })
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
