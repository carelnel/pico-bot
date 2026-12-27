// SQLite through Node's built-in module, so a release has no compiled add-ons and the same build
// runs on any processor (x64 Proxmox host or an ARM board).
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fromOverrides } from '../../shared/overrides'

let db: DatabaseSync | undefined

/** Where the database lives. One folder to back up. */
export function dataDir(): string {
  return resolve(process.env.DATA_DIR || '.data')
}

/** Each entry runs once, in order; never edit one that has shipped, add a new one. */
export const migrations: (string | ((db: DatabaseSync) => void))[] = [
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
  // 0.6: reminders, alarms and timers that survive a restart, what the robot told you, lists, things
  // to remember, the robot's own calendar, and small bits of state (last greeting, focus sessions).
  `CREATE TABLE reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    robot_id TEXT REFERENCES robots(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'reminder',
    text TEXT NOT NULL DEFAULT '',
    due_at TEXT NOT NULL,
    repeat TEXT NOT NULL DEFAULT '',
    seconds INTEGER,
    status TEXT NOT NULL DEFAULT 'pending',
    source TEXT NOT NULL DEFAULT 'voice',
    created_at TEXT NOT NULL,
    fired_at TEXT
  );
  CREATE INDEX reminders_due ON reminders(status, due_at);
  CREATE TABLE notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    robot_id TEXT REFERENCES robots(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    delivery TEXT NOT NULL,
    created_at TEXT NOT NULL,
    delivered_at TEXT
  );
  CREATE INDEX notifications_robot ON notifications(robot_id, id DESC);
  CREATE TABLE list_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    list TEXT NOT NULL,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE local_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL,
    title TEXT NOT NULL,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    all_day INTEGER NOT NULL DEFAULT 0,
    location TEXT,
    source TEXT NOT NULL DEFAULT 'voice',
    created_at TEXT NOT NULL
  );
  CREATE TABLE kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );`,
  // 0.10: how the robot is doing (a sample every few minutes), what went wrong (on the robot or
  // here), and a count per day of everything worth a chart.
  `CREATE TABLE health (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
    at TEXT NOT NULL,
    memory INTEGER,
    rssi INTEGER,
    storage INTEGER,
    temp REAL,
    lag INTEGER,
    late INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX health_robot ON health(robot_id, id DESC);
  CREATE TABLE reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    robot_id TEXT REFERENCES robots(id) ON DELETE CASCADE,
    source TEXT NOT NULL DEFAULT 'robot',
    level TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    detail TEXT,
    seen INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX reports_at ON reports(id DESC);
  CREATE TABLE tallies (
    day TEXT NOT NULL,
    robot_id TEXT NOT NULL,
    metric TEXT NOT NULL,
    value REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (day, robot_id, metric)
  );
  ALTER TABLE conversations ADD COLUMN kind TEXT;
  INSERT INTO tallies (day, robot_id, metric, value)
    SELECT substr(created_at, 1, 10), robot_id, 'talks', COUNT(*) FROM conversations GROUP BY 1, 2;
  INSERT INTO tallies (day, robot_id, metric, value)
    SELECT substr(created_at, 1, 10), robot_id, 'words', SUM(length(reply) - length(replace(reply, ' ', '')) + 1) FROM conversations GROUP BY 1, 2;
  INSERT INTO tallies (day, robot_id, metric, value)
    SELECT substr(created_at, 1, 10), robot_id, 'ms', SUM(ms) FROM conversations GROUP BY 1, 2;
  INSERT INTO tallies (day, robot_id, metric, value)
    SELECT substr(created_at, 1, 10), robot_id, 'hour:' || substr(created_at, 12, 2), COUNT(*) FROM conversations GROUP BY 1, 2, 3;
  INSERT INTO tallies (day, robot_id, metric, value)
    SELECT substr(created_at, 1, 10), robot_id, 'pats', COUNT(*) FROM events WHERE type = 'touch' GROUP BY 1, 2;`,
  // 0.16: every robot has settings of its own, a section at a time, instead of a handful of
  // exceptions to the shared ones (the "overrides" column, which nothing reads any more).
  (db) => {
    db.exec(`CREATE TABLE robot_settings (
      robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
      section TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (robot_id, section)
    )`)
    adoptOverrides(db)
  },
  // What was changed in the settings and when, so one change can be undone; and the internet speed
  // over time (the results kept so far go in as its beginning).
  `CREATE TABLE setting_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    what TEXT,
    undo_of INTEGER,
    undone_at TEXT,
    entries TEXT NOT NULL
  );
  CREATE TABLE speed_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    down REAL,
    up REAL,
    ping REAL,
    place TEXT NOT NULL DEFAULT '',
    auto INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX speed_log_at ON speed_log(at);
  INSERT INTO speed_log (at, down, up, ping, place)
    SELECT json_extract(value, '$.at'), json_extract(value, '$.down'), json_extract(value, '$.up'), json_extract(value, '$.ping'), COALESCE(json_extract(value, '$.place'), '')
    FROM json_each(COALESCE((SELECT value FROM kv WHERE key = 'speedtest:history'), '[]')) WHERE json_extract(value, '$.at') IS NOT NULL;`,
  // After 0.18: a double tap on a button that talks starts a conversation. Saved buttons hold every
  // press, so "nothing" there is what the page wrote down, not something anybody chose.
  (db) => {
    type Button = Record<string, { do?: string } | undefined>
    for (const table of ['settings', 'robot_settings']) {
      for (const row of db.prepare(`SELECT rowid AS id, value FROM ${table} WHERE section = 'buttons'`).all() as { id: number; value: string }[]) {
        const buttons = parseJson<Record<string, Button>>(row.value, {})
        const right = buttons.right
        if (right?.tap?.do !== 'talk' || right.double?.do !== 'none' || right.triple?.do !== 'none') continue
        right.double = { ...right.double, do: 'converse' }
        db.prepare(`UPDATE ${table} SET value = ? WHERE rowid = ?`).run(JSON.stringify(buttons), row.id)
      }
    }
  },
  // 0.21: an AI of your own is a choice beside Claude and OpenAI.
  (db) => adoptOwnAi(db),
]

/**
 * Until 0.21 an AI server of your own was an address filled in under OpenAI, with OpenAI's model and
 * key used for it. Those move to a place of their own. The key moves along rather than being copied:
 * whoever talked only to their own server still does. Also for a backup from before then.
 */
export function adoptOwnAi(db: DatabaseSync): void {
  type Bag = Record<string, unknown>
  const read = (section: string) => parseJson<Bag>((db.prepare('SELECT value FROM settings WHERE section = ?').get(section) as { value: string } | undefined)?.value, {})
  const { openaiBaseUrl, ...chat } = read('chat')
  if (openaiBaseUrl === undefined) return
  db.prepare("UPDATE settings SET value = ? WHERE section = 'chat'").run(JSON.stringify(chat))
  const url = String(openaiBaseUrl).trim()
  if (!url) return
  const moved = ({ openaiModel, ...rest }: Bag): Bag => ({
    ...rest,
    ...(rest.provider === 'openai' ? { provider: 'local' } : {}),
    ...(openaiModel === undefined ? {} : { localModel: openaiModel }),
  })
  const { openaiKey, ...ai } = moved(read('ai'))
  const at = now()
  db.prepare("INSERT INTO settings (section, value, updated_at) VALUES ('ai', ?, ?) ON CONFLICT(section) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify({ ...ai, localUrl: url, ...(openaiKey ? { localKey: openaiKey } : {}) }), at)
  for (const row of db.prepare("SELECT robot_id AS id, value FROM robot_settings WHERE section = 'ai'").all() as { id: string; value: string }[]) {
    db.prepare("UPDATE robot_settings SET value = ? WHERE robot_id = ? AND section = 'ai'").run(JSON.stringify(moved(parseJson<Bag>(row.value, {}))), row.id)
  }
}

/** Turns the exceptions a robot had before 0.16 into settings of its own. Also for a backup from before then. */
export function adoptOverrides(db: DatabaseSync): void {
  const saved = Object.fromEntries((db.prepare('SELECT section, value FROM settings').all() as { section: string; value: string }[]).map((r) => [r.section, parseJson<Record<string, unknown>>(r.value, {})]))
  for (const robot of db.prepare("SELECT id, overrides FROM robots WHERE overrides != '{}'").all() as { id: string; overrides: string }[]) {
    for (const [section, value] of Object.entries(fromOverrides(parseJson(robot.overrides, {}), saved))) {
      db.prepare('INSERT OR REPLACE INTO robot_settings (robot_id, section, value, updated_at) VALUES (?, ?, ?, ?)').run(robot.id, section, JSON.stringify(value), now())
    }
  }
}

export function useDb(): DatabaseSync {
  if (db) return db
  mkdirSync(dataDir(), { recursive: true })
  db = new DatabaseSync(join(dataDir(), 'pico-bot.db'))
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let version = row.user_version; version < migrations.length; version++) {
    db.exec('BEGIN')
    try {
      const step = migrations[version]!
      if (typeof step === 'string') db.exec(step)
      else step(db)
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

/** Small bits of state that should survive a restart: the last greeting, a running focus session. */
export function kvGet<T>(key: string, fallback: T): T {
  const row = useDb().prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined
  return parseJson(row?.value, fallback)
}

export function kvSet(key: string, value: unknown): void {
  if (value === null || value === undefined) {
    useDb().prepare('DELETE FROM kv WHERE key = ?').run(key)
    return
  }
  useDb().prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value))
}
