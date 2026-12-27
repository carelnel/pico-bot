// What was changed in the settings, and when, so that one change can be undone without putting back
// a whole backup. Every save goes through `remember`, which looks at the settings before and after
// and keeps what is different: the shared values, and each robot's own beside them.
import type { ChangeEntry, SettingChange } from '../../shared/changes'
import type { RobotSection, RobotSettings } from '../../shared/robotSettings'
import { isRobotSection, withRobot } from '../../shared/robotSettings'
import type { Settings, SettingsSection } from '../../shared/settings'
import { secretFields, settingsSchema } from '../../shared/settings'
import { now, parseJson, useDb } from './db'
import { baseSettings, robotSettings, updateBase } from './settings'

/** What you turn up, down, on and off all day. A list of those would bury the changes worth undoing. */
const passing: Partial<Record<SettingsSection, string[]>> = {
  sound: ['mode', 'modeUntil', 'muted'],
  voice: ['volume'],
  face: ['brightness'],
  chest: ['brightness'],
  demo: ['on', 'until'],
  // (The token goes with the address: one of them put back without the other would be wrong.)
  home: ['url', 'token'],
}
const KEEP = 300
const KEEP_DAYS = 180
/** A slider that saves as it moves is one change, not twenty. */
const SAME_CHANGE_MS = 2 * 60_000

type Bag = Record<string, Record<string, unknown>>
interface Snapshot { base: Settings; own: Map<string, RobotSettings> }

function snapshot(): Snapshot {
  const ids = (useDb().prepare("SELECT id FROM robots WHERE status = 'paired'").all() as { id: string }[]).map((r) => r.id)
  return { base: baseSettings(), own: new Map(ids.map((id) => [id, robotSettings(id)])) }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** One value that changed. A key/password is only noted as changed: the old one is not kept lying around. */
function entry(robotId: string | null, section: string, key: string, from: Record<string, unknown> | undefined, to: Record<string, unknown> | undefined): ChangeEntry {
  if (secretFields[section]?.includes(key)) return { robotId, section, key, secret: true }
  return {
    robotId, section, key,
    ...(from && key in from ? { before: from[key] } : {}),
    ...(to && key in to ? { after: to[key] } : {}),
  }
}

function difference(a: Snapshot, b: Snapshot): ChangeEntry[] {
  const out: ChangeEntry[] = []
  const shared = new Set<string>()
  const skip = (section: string, key: string) => Boolean(passing[section as SettingsSection]?.includes(key))
  for (const [section, was] of Object.entries(a.base as Bag)) {
    const is = (b.base as Bag)[section]!
    for (const key of new Set([...Object.keys(was), ...Object.keys(is)])) {
      if (skip(section, key) || same(was[key], is[key])) continue
      shared.add(`${section}.${key}`)
      out.push(entry(null, section, key, was, is))
    }
  }
  for (const [id, was] of a.own) {
    const is = b.own.get(id)
    if (!is) continue
    const [sawBefore, seesNow] = [withRobot(a.base, was) as Bag, withRobot(b.base, is) as Bag]
    for (const section of new Set([...Object.keys(was), ...Object.keys(is)]) as Set<RobotSection>) {
      const [x, y] = [was[section] as Record<string, unknown> | undefined, is[section] as Record<string, unknown> | undefined]
      for (const key of new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])) {
        if (skip(section, key) || same(x?.[key], y?.[key])) continue
        // A page saves all of its values, so many become "its own" without being any different. Those
        // only matter when the shared value moved under them in the same save.
        if (same(sawBefore[section]?.[key], seesNow[section]?.[key]) && !shared.has(`${section}.${key}`)) continue
        const e = entry(id, section, key, x, y)
        const followed = { ...(x && key in x ? {} : { before: sawBefore[section]?.[key] }), ...(y && key in y ? {} : { after: seesNow[section]?.[key] }) }
        out.push(e.secret || !Object.keys(followed).length ? e : { ...e, followed })
      }
    }
  }
  return out
}

interface Row { id: number; at: string; what: string | null; undo_of: number | null; undone_at: string | null; entries: string }
const idOf = (e: ChangeEntry) => `${e.robotId ?? ''}|${e.section}|${e.key}`
const keysOf = (entries: ChangeEntry[]) => entries.map(idOf).sort().join(' ')

function write(entries: ChangeEntry[], note: Note): void {
  if (!entries.length) return
  const db = useDb()
  const last = db.prepare('SELECT * FROM setting_changes ORDER BY id DESC LIMIT 1').get() as Row | undefined
  if (last && !note.what && !note.undoOf && !last.what && !last.undo_of && !last.undone_at && Date.now() - Date.parse(last.at) < SAME_CHANGE_MS) {
    const before = parseJson<ChangeEntry[]>(last.entries, [])
    if (keysOf(before) === keysOf(entries)) {
      const first = new Map(before.map((e) => [idOf(e), e]))
      const joined = entries.map((e): ChangeEntry => {
        const { before: _, followed, ...rest } = e
        const was = first.get(idOf(e))!
        const joinedFollowed = { ...(was.followed && 'before' in was.followed ? { before: was.followed.before } : {}), ...(followed && 'after' in followed ? { after: followed.after } : {}) }
        return { ...rest, ...('before' in was ? { before: was.before } : {}), ...(Object.keys(joinedFollowed).length ? { followed: joinedFollowed } : {}) }
      }).filter((e) => e.secret || 'before' in e !== 'after' in e || !same(e.before, e.after))
      if (joined.length) db.prepare('UPDATE setting_changes SET at = ?, entries = ? WHERE id = ?').run(now(), JSON.stringify(joined), last.id)
      else db.prepare('DELETE FROM setting_changes WHERE id = ?').run(last.id)
      return
    }
  }
  db.prepare('INSERT INTO setting_changes (at, what, undo_of, entries) VALUES (?, ?, ?, ?)').run(now(), note.what ?? null, note.undoOf ?? null, JSON.stringify(entries))
  db.prepare('DELETE FROM setting_changes WHERE at < ? OR id NOT IN (SELECT id FROM setting_changes ORDER BY id DESC LIMIT ?)').run(new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString(), KEEP)
}

interface Note { what?: string; undoOf?: number }
let inside = false

/** Runs something that may change settings, and keeps what it changed. One inside another counts as one. */
export function remember<T>(run: () => T, note: Note = {}): T {
  if (inside) return run()
  inside = true
  try {
    const before = snapshot()
    const out = run()
    // The change itself is what counts: a note of it that can't be written must not undo the save.
    try {
      write(difference(before, snapshot()), note)
    } catch (error) {
      console.error('[changes]', error)
    }
    return out
  } finally {
    inside = false
  }
}

/** Runs something that changes settings by itself, day in day out: not worth a line in the list. */
export function unlisted<T>(run: () => T): T {
  if (inside) return run()
  inside = true
  try {
    return run()
  } finally {
    inside = false
  }
}

/** The value as it is saved now; undefined when a robot has none of its own. */
function saved(e: ChangeEntry, at: Snapshot): unknown {
  return e.robotId ? (at.own.get(e.robotId) as Bag | undefined)?.[e.section]?.[e.key] : (at.base as Bag)[e.section]?.[e.key]
}

export function listChanges(limit = 100): SettingChange[] {
  const rows = useDb().prepare('SELECT * FROM setting_changes ORDER BY id DESC LIMIT ?').all(limit) as unknown as Row[]
  const at = snapshot()
  return rows.map((r) => {
    const entries = parseJson<ChangeEntry[]>(r.entries, [])
    const kept = entries.filter((e) => !e.secret && (!e.robotId || at.own.has(e.robotId)))
    return {
      id: r.id, at: r.at, what: r.what, undoOf: r.undo_of, undone: Boolean(r.undone_at), entries,
      canUndo: !r.undone_at && kept.length > 0,
      since: kept.some((e) => !same(saved(e, at), e.after)),
    }
  })
}

/** Puts back the values from before one change. That is a change of its own, so it can be undone as well. */
export function undoChange(id: number): { back: number; left: number } {
  const db = useDb()
  const row = db.prepare('SELECT * FROM setting_changes WHERE id = ?').get(id) as Row | undefined
  if (!row) throw createError({ statusCode: 404, statusMessage: 'That change is too old: it is no longer kept.' })
  if (row.undone_at) throw createError({ statusCode: 409, statusMessage: 'That change was already undone.' })
  const entries = parseJson<ChangeEntry[]>(row.entries, [])
  const robots = new Set((db.prepare("SELECT id FROM robots WHERE status = 'paired'").all() as { id: string }[]).map((r) => r.id))
  const usable = entries.filter((e) => !e.secret && (!e.robotId || robots.has(e.robotId)))
  if (!usable.length) throw createError({ statusCode: 409, statusMessage: 'There is nothing to put back: a key or password is not kept, or the robot is gone.' })
  remember(() => {
    db.exec('BEGIN')
    try {
      for (const e of usable.filter((x) => !x.robotId)) {
        const section = e.section as SettingsSection
        const fits = settingsSchema.shape[section]?.safeParse({ ...baseSettings()[section], [e.key]: e.before })
        if (fits?.success) updateBase(section, { [e.key]: e.before })
      }
      for (const e of usable) {
        if (!e.robotId || !isRobotSection(e.section)) continue
        // Its name lives with the robot itself.
        if (e.section === 'ai' && e.key === 'robotName') {
          if (typeof e.before === 'string' && e.before) db.prepare('UPDATE robots SET name = ? WHERE id = ?').run(e.before, e.robotId)
          continue
        }
        const own = db.prepare('SELECT value FROM robot_settings WHERE robot_id = ? AND section = ?').get(e.robotId, e.section) as { value: string } | undefined
        const { [e.key]: _, ...rest } = parseJson<Record<string, unknown>>(own?.value, {})
        const next = 'before' in e ? { ...rest, [e.key]: e.before } : rest
        db.prepare('INSERT INTO robot_settings (robot_id, section, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(robot_id, section) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(e.robotId, e.section, JSON.stringify(next), now())
      }
      db.prepare('UPDATE setting_changes SET undone_at = ? WHERE id = ?').run(now(), id)
      // Undoing an undo: the first change stands again, and can be undone again.
      if (row.undo_of) db.prepare('UPDATE setting_changes SET undone_at = NULL WHERE id = ?').run(row.undo_of)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }, { undoOf: id })
  return { back: usable.length, left: entries.length - usable.length }
}
