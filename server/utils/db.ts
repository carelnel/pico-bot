// SQLite through Node's built-in module, so a release has no compiled add-ons and the same build
// runs on any processor (x64 Proxmox host or an ARM board).
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

let db: DatabaseSync | undefined

/** Where the database lives. One folder to back up. */
export function dataDir(): string {
  return resolve(process.env.DATA_DIR || '.data')
}

/** Each entry runs once, in order; never edit one that has shipped, add a new one. */
const migrations = [
  `CREATE TABLE robots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    board TEXT,
    firmware TEXT,
    ip TEXT,
    mac TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    secret_hash TEXT NOT NULL,
    pair_code TEXT,
    capabilities TEXT NOT NULL DEFAULT '{}',
    state TEXT NOT NULL DEFAULT '{}',
    overrides TEXT NOT NULL DEFAULT '{}',
    first_seen TEXT NOT NULL,
    last_seen TEXT,
    last_active TEXT,
    paired_at TEXT
  );
  CREATE TABLE commands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    summary TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'portal',
    status TEXT NOT NULL DEFAULT 'queued',
    error TEXT,
    created_at TEXT NOT NULL,
    sent_at TEXT,
    done_at TEXT
  );
  CREATE INDEX commands_robot ON commands(robot_id, id DESC);
  CREATE TABLE conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
    heard TEXT NOT NULL,
    reply TEXT NOT NULL,
    expression TEXT,
    ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX conversations_robot ON conversations(robot_id, id DESC);
  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE settings (
    section TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
]

export function useDb(): DatabaseSync {
  if (db) return db
  mkdirSync(dataDir(), { recursive: true })
  db = new DatabaseSync(join(dataDir(), 'pico-bot.db'))
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let version = row.user_version; version < migrations.length; version++) {
    db.exec('BEGIN')
    try {
      db.exec(migrations[version]!)
      db.exec(`PRAGMA user_version = ${version + 1}`)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return db
}

/** Tests open a fresh database per run. */
export function closeDb(): void {
  db?.close()
  db = undefined
}

export const now = () => new Date().toISOString()

export function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}
