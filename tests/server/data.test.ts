import { freshData, secretOf, statusOf } from './setup'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { hashPasswordForTest } from './setup-auth'
import { listBackups, makeBackup, readBackupFile, restoreBackup, tickAutoBackup } from '../../server/utils/backup'
import { closeDb, kvGet, kvSet, migrations, useDb } from '../../server/utils/db'
import { hideSecrets } from '../../server/utils/diagnostics'
import { addListItems, addMemory, addReminder, listItems, memories, pendingReminders } from '../../server/utils/reminders'
import { announce, getRobot, listRobots, pair, saveConversation } from '../../server/utils/robots'
import { getSettings, publicSettings, updateSection } from '../../server/utils/settings'
import { charts } from '../../server/utils/stats'

beforeEach(() => void freshData())

function paired(id: string, n = 1) {
  pair(id, announce({ id, secret: secretOf(n), name: id }, '10.0.0.5').code!)
  return getRobot(id)
}

describe('a database from an older version', () => {
  /** A data folder as version `upTo` of the schema left it (1 = up to 0.5, 2 = 0.6 to 0.9). */
  function oldData(upTo: number, fill: (db: DatabaseSync) => void): void {
    closeDb()
    const dir = mkdtempSync(join(tmpdir(), 'pico-bot-old-'))
    process.env.DATA_DIR = dir
    const db = new DatabaseSync(join(dir, 'pico-bot.db'))
    for (let v = 0; v < upTo; v++) db.exec(migrations[v]!)
    db.exec(`PRAGMA user_version = ${upTo}`)
    fill(db)
    db.close()
  }
  const robot = (db: DatabaseSync) => db.prepare("INSERT INTO robots (id, name, status, secret_hash, first_seen, last_seen) VALUES ('pb-old', 'Old Pico', 'paired', 'x', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')").run()

  it('comes up to date from the first release, keeping robots, settings and talk', () => {
    oldData(1, (db) => {
      robot(db)
      db.prepare("INSERT INTO settings (section, value, updated_at) VALUES ('voice', ?, '2026-12-01T10:00:00.000Z')").run(JSON.stringify({ volume: 35, ttsVoice: 'en_GB-alba-medium' }))
      const say = db.prepare("INSERT INTO conversations (robot_id, heard, reply, expression, ms, created_at) VALUES ('pb-old', ?, ?, 'happy', 900, ?)")
      say.run('hello', 'Hello there you', '2026-12-01T10:05:00.000Z')
      say.run('time', 'It is ten', '2026-12-01T14:30:00.000Z')
      say.run('bye', 'Bye', '2026-12-02T09:00:00.000Z')
      db.prepare("INSERT INTO events (robot_id, type, created_at) VALUES ('pb-old', 'touch', '2026-12-01T11:00:00.000Z')").run()
    })
    const db = useDb()
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(migrations.length)
    expect(listRobots('paired').map((r) => r.name)).toEqual(['Old Pico'])
    const s = getSettings()
    expect(s.voice.volume).toBe(35)
    expect(s.voice.ttsVoice).toBe('en_GB-alba-medium')
    // Settings that didn't exist yet take their defaults.
    expect(s.system).toBeDefined()
    expect(s.hooks.enabled).toBe(false)
    // The old conversations were counted into the day-by-day stats.
    const tally = (day: string, metric: string) => (db.prepare("SELECT value FROM tallies WHERE day = ? AND robot_id = 'pb-old' AND metric = ?").get(day, metric) as { value: number } | undefined)?.value
    expect(tally('2026-12-01', 'talks')).toBe(2)
    expect(tally('2026-12-01', 'words')).toBe(6)
    expect(tally('2026-12-01', 'pats')).toBe(1)
    expect(tally('2026-12-02', 'talks')).toBe(1)
    // And everything added since works on it.
    addReminder({ robotId: 'pb-old', text: 'tea', dueAt: new Date(Date.now() + 60_000) })
    saveConversation('pb-old', 'hi', 'Hi again', 'happy', 500, 'chat')
    expect(pendingReminders()).toHaveLength(1)
    expect(charts(7).totals.sum.talks).toBeGreaterThanOrEqual(1)
  })

  it('comes up to date from 0.6 to 0.9, keeping reminders, lists and notes', () => {
    oldData(2, (db) => {
      robot(db)
      db.prepare("INSERT INTO reminders (robot_id, kind, text, due_at, repeat, created_at) VALUES ('pb-old', 'alarm', 'up', '2099-01-01T06:00:00.000Z', 'daily', '2026-12-01T10:00:00.000Z')").run()
      db.prepare("INSERT INTO list_items (list, text, created_at) VALUES ('shopping', 'milk', '2026-12-01T10:00:00.000Z')").run()
      db.prepare("INSERT INTO memories (text, created_at) VALUES ('likes tea', '2026-12-01T10:00:00.000Z')").run()
      db.prepare("INSERT INTO kv (key, value) VALUES ('portal-password', ?)").run(JSON.stringify(hashPasswordForTest('old-password')))
    })
    expect(pendingReminders().map((r) => [r.kind, r.text, r.repeat])).toEqual([['alarm', 'up', 'daily']])
    expect(listItems('shopping').map((i) => i.text)).toEqual(['milk'])
    expect(memories().map((m) => m.text)).toEqual(['likes tea'])
    expect(kvGet('portal-password', null)).not.toBeNull()
  })

  it('leaves the database untouched when an upgrade step fails halfway', () => {
    oldData(1, (db) => {
      robot(db)
      // Something already in the way of the next step.
      db.exec('CREATE TABLE memories (oops TEXT)')
    })
    expect(() => useDb()).toThrow()
    closeDb()
    const db = new DatabaseSync(join(process.env.DATA_DIR!, 'pico-bot.db'))
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(1)
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'reminders'").get()).toBeUndefined()
    db.close()
  })
})

describe('settings', () => {
  it('never hands secrets to the browser', () => {
    updateSection('ai', { anthropicKey: 'sk-ant-very-secret' })
    updateSection('day', { caldavPassword: 'dav-secret' })
    const shown = JSON.stringify(publicSettings())
    expect(shown).not.toContain('sk-ant-very-secret')
    expect(shown).not.toContain('dav-secret')
    expect(publicSettings().secretsSet['ai.anthropicKey']).toBe(true)
  })

  it('keeps a saved secret when the form sends it back empty, and clears it on null', () => {
    updateSection('ai', { anthropicKey: 'sk-ant-very-secret' })
    updateSection('ai', { anthropicKey: '', robotName: 'Bolt' })
    expect(getSettings().ai.anthropicKey).toBe('sk-ant-very-secret')
    updateSection('ai', { anthropicKey: null })
    expect(getSettings().ai.anthropicKey).toBe('')
  })

  it('refuses values that don\'t fit, and unknown sections', () => {
    expect(statusOf(() => updateSection('voice', { volume: 900 }))).toBe(400)
    expect(statusOf(() => updateSection('nope' as never, {}))).toBe(404)
  })

  it('only takes web addresses for radio stations and calendar links', () => {
    expect(statusOf(() => updateSection('music', { stations: [{ name: 'Local file', url: 'file:///etc/passwd' }] }))).toBe(400)
    expect(statusOf(() => updateSection('music', { stations: [{ name: 'Trick', url: 'concat:/etc/passwd|/etc/hosts' }] }))).toBe(400)
    expect(statusOf(() => updateSection('calendar', { feeds: [{ name: 'x', url: 'file:///etc/passwd' }] }))).toBe(400)
    expect(statusOf(() => updateSection('music', { stations: [{ name: 'Radio', url: 'https://example.com/stream.mp3' }] }))).toBeUndefined()
    expect(statusOf(() => updateSection('calendar', { feeds: [{ name: 'Home', url: 'webcal://example.com/cal.ics' }] }))).toBeUndefined()
  })

  it('keeps the rest of a section when one saved value no longer fits', () => {
    updateSection('voice', { volume: 35, recordSeconds: 7 })
    const saved = JSON.parse((useDb().prepare("SELECT value FROM settings WHERE section = 'voice'").get() as { value: string }).value)
    useDb().prepare("UPDATE settings SET value = ? WHERE section = 'voice'").run(JSON.stringify({ ...saved, sttModel: 'a-model-that-was-removed' }))
    const voice = getSettings().voice
    expect(voice.volume).toBe(35)
    expect(voice.recordSeconds).toBe(7)
    expect(voice.sttModel).toBe('base')
  })
})

describe('backups', () => {
  it('holds robots, settings, reminders, lists and notes, and puts them back', () => {
    paired('pb-one')
    updateSection('ai', { robotName: 'Bolt' })
    addReminder({ robotId: 'pb-one', text: 'tea', dueAt: new Date(Date.now() + 3600_000), repeat: 'daily' })
    addListItems('shopping', ['milk', 'eggs'])
    addMemory('likes tea')
    const backup = JSON.parse(JSON.stringify(makeBackup('0.10.0')))

    freshData()
    expect(listRobots()).toHaveLength(0)
    const result = restoreBackup(backup)
    expect(result.rows).toBeGreaterThan(4)
    expect(getRobot('pb-one').status).toBe('paired')
    // Still paired means its secret came along: it can say hello without being paired again.
    expect(announce({ id: 'pb-one', secret: secretOf(1) }, undefined).status).toBe('paired')
    expect(getSettings().ai.robotName).toBe('Bolt')
    expect(pendingReminders().map((r) => [r.text, r.repeat, r.robotId])).toEqual([['tea', 'daily', 'pb-one']])
    expect(listItems('shopping').map((i) => i.text)).toEqual(['milk', 'eggs'])
    expect(memories().map((m) => m.text)).toEqual(['likes tea'])
  })

  it('leaves the portal password and sign-ins out, and never overwrites them', () => {
    kvSet('portal-password', hashPasswordForTest('first-password'))
    kvSet('portal-sessions', { abc: Date.now() + 1000 })
    kvSet('portal-notify-key', 'notify-key-1')
    kvSet('spotify-tokens', { access: 'spotify-access', refresh: 'spotify-refresh' })
    kvSet('badges', ['first'])
    const backup = makeBackup('0.10.0')
    const text = JSON.stringify(backup)
    for (const secret of ['portal-password', 'portal-sessions', 'notify-key-1', 'spotify-access', 'spotify-refresh']) expect(text).not.toContain(secret)
    expect(text).toContain('badges')

    // A backup that was tampered with can't sign anyone in or change the password.
    const forged = JSON.parse(text)
    forged.tables.kv.push({ key: 'portal-password', value: 'null' }, { key: 'portal-sessions', value: JSON.stringify({ evil: Date.now() + 1e9 }) })
    restoreBackup(forged)
    expect(kvGet('portal-password', null)).toEqual(hashPasswordForTest('first-password'))
    expect(kvGet<Record<string, number>>('portal-sessions', {})).not.toHaveProperty('evil')
    expect(kvGet('spotify-tokens', null)).not.toBeNull()
  })

  it('refuses a file that isn\'t a backup and changes nothing', () => {
    paired('pb-one')
    for (const bad of [null, 'hello', [], {}, { app: 'something-else', tables: {} }, { app: 'pico-bot', tables: {} }, { app: 'pico-bot', tables: { settings: 'no' } }]) {
      expect(statusOf(() => restoreBackup(bad))).toBe(400)
    }
    expect(listRobots()).toHaveLength(1)
  })

  it('rolls everything back when a backup is broken halfway through', () => {
    paired('pb-one')
    addListItems('todo', ['keep me'])
    const backup = JSON.parse(JSON.stringify(makeBackup('0.10.0')))
    // A reminder for a robot that isn't in the backup can't be put back.
    backup.tables.list_items = [{ id: 1, list: 'todo', text: 'from the backup', done: 0, created_at: '2026-01-01T00:00:00.000Z' }]
    backup.tables.reminders = [{ id: 1, robot_id: 'pb-ghost', kind: 'reminder', text: 'x', due_at: '2099-01-01T00:00:00.000Z', repeat: '', status: 'pending', source: 'voice', created_at: '2026-01-01T00:00:00.000Z' }]
    expect(statusOf(() => restoreBackup(backup))).toBe(400)
    expect(listItems('todo').map((i) => i.text)).toEqual(['keep me'])
  })

  it('ignores columns and tables it doesn\'t know, so a backup from another version goes in', () => {
    paired('pb-one')
    const backup = JSON.parse(JSON.stringify(makeBackup('9.9.9')))
    backup.tables.robots[0].a_future_column = 'x'
    backup.tables.robots[0]['name = \'hacked\' --'] = 'x'
    backup.tables.a_future_table = [{ a: 1 }]
    backup.tables['robots; DROP TABLE robots'] = [{ a: 1 }]
    restoreBackup(backup)
    expect(getRobot('pb-one').name).toBe('pb-one')
  })

  it('only writes personality files with safe names', () => {
    const dir = process.env.DATA_DIR!
    const backup = JSON.parse(JSON.stringify(makeBackup('0.10.0')))
    backup.personalities = { 'grumpy.md': '# Grumpy', '../../escape.md': 'no', '..\\escape.md': 'no', 'evil.sh': 'no', '/etc/cron.d/x.md': 'no' }
    expect(restoreBackup(backup).personalities).toBe(1)
    expect(readFileSync(join(dir, 'personalities', 'grumpy.md'), 'utf8')).toBe('# Grumpy')
  })

  it('writes one backup a day, keeps the newest few, and only reads its own files', () => {
    updateSection('system', { autoBackup: true, keepBackups: 3 })
    const dir = join(process.env.DATA_DIR!, 'backups')
    expect(tickAutoBackup()).toMatch(/^pico-bot-\d{4}-\d{2}-\d{2}\.json$/)
    expect(tickAutoBackup()).toBeNull()
    for (const day of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']) writeFileSync(join(dir, `pico-bot-${day}.json`), '{}')
    tickAutoBackup(true)
    expect(listBackups()).toHaveLength(3)
    expect(listBackups().map((b) => b.name)).not.toContain('pico-bot-2026-01-01.json')
    for (const name of ['../pico-bot.db', '..%2fpico-bot.db', 'pico-bot-2026-01-04.json/../../pico-bot.db', '/etc/passwd', '']) expect(statusOf(() => readBackupFile(name))).toBe(404)
  })
})

describe('what a robot sends for the Diagnostics page', () => {
  it('has passwords and secrets blanked, however they are written', () => {
    const text = [
      'WIFI_PASSWORD = "hunter2-wifi"',
      "WIFI_PASSWORD = 'single-quoted-pass'",
      '{"networks": [{"ssid": "Home", "password": "json-pass-1"}], "secret": "abcdef0123456789abcdef"}',
      '"password": "with \\" a quote inside"',
      "'token': 'tok-123456'",
    ].join('\n')
    const hidden = hideSecrets(text)
    for (const secret of ['hunter2-wifi', 'single-quoted-pass', 'json-pass-1', 'abcdef0123456789abcdef', 'a quote inside', 'tok-123456']) expect(hidden).not.toContain(secret)
    expect(hidden).toContain('"ssid": "Home"')
    expect(hidden).toContain('WIFI_PASSWORD = "(hidden)"')
  })
})
