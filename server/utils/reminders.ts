// Reminders, alarms and timers. All three are a moment in the future with something to say when it
// comes; they live in the database, so a restart of the server doesn't forget them.
import { keepMemory } from './memory'
import { clockTime, zonedDate } from '../../shared/clock'
import type { Repeat } from '../../shared/when'
import { nextRepeat } from '../../shared/when'
import { now, useDb } from './db'
import { timeZone } from './settings'

export type ReminderKind = 'reminder' | 'alarm' | 'timer'

export interface Reminder {
  id: number
  robotId: string | null
  kind: ReminderKind
  text: string
  dueAt: string
  repeat: Repeat
  /** For a timer: how long it was set for. */
  seconds: number | null
  status: 'pending' | 'done' | 'cancelled'
  source: 'voice' | 'portal' | 'ai'
  createdAt: string
  firedAt: string | null
}

interface Row {
  id: number
  robot_id: string | null
  kind: ReminderKind
  text: string
  due_at: string
  repeat: Repeat
  seconds: number | null
  status: Reminder['status']
  source: Reminder['source']
  created_at: string
  fired_at: string | null
}

const record = (r: Row): Reminder => ({ id: r.id, robotId: r.robot_id, kind: r.kind, text: r.text, dueAt: r.due_at, repeat: r.repeat, seconds: r.seconds, status: r.status, source: r.source, createdAt: r.created_at, firedAt: r.fired_at })

/** How far ahead of UTC the robots' time zone is at one real moment, in milliseconds. */
function zoneOffset(real: number): number {
  const t = clockTime(timeZone(), new Date(real))
  return Date.UTC(t.y, t.mo - 1, t.d, t.h, t.m, t.s) - Math.floor(real / 1000) * 1000
}

/**
 * A wall-clock date (as parseWhen gives it) as a real moment. The zone's distance from UTC is taken
 * at that date, not today's: "next Monday at 8" said the week before the clocks change is still 8.
 * (A time the clocks skip, 02:30 on the night they go forward, lands an hour later.)
 */
export function fromWallClock(wall: Date): Date {
  const fields = Date.UTC(wall.getFullYear(), wall.getMonth(), wall.getDate(), wall.getHours(), wall.getMinutes(), wall.getSeconds(), wall.getMilliseconds())
  // Twice: the first guess can sit on the other side of a clock change from the answer.
  const guess = fields - zoneOffset(fields)
  return new Date(fields - zoneOffset(guess))
}

/** The moment a spoken time means: a delay ("in ten minutes") counts from now, whatever the clocks do. */
export function whenToDate(when: { at: Date; inSeconds?: number }): Date {
  return when.inSeconds ? new Date(Date.now() + when.inSeconds * 1000) : fromWallClock(when.at)
}
/** A real moment as a wall-clock date in the robots' time zone. */
export const toWallClock = (real: Date): Date => zonedDate(timeZone(), real)

export function addReminder(r: { robotId?: string | null; kind?: ReminderKind; text?: string; dueAt: Date; repeat?: Repeat; seconds?: number | null; source?: Reminder['source'] }): Reminder {
  const result = useDb()
    .prepare('INSERT INTO reminders (robot_id, kind, text, due_at, repeat, seconds, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(r.robotId ?? null, r.kind ?? 'reminder', (r.text ?? '').trim().slice(0, 200), r.dueAt.toISOString(), r.repeat ?? '', r.seconds ?? null, r.source ?? 'voice', now())
  return getReminder(Number(result.lastInsertRowid))!
}

export function getReminder(id: number): Reminder | undefined {
  const row = useDb().prepare('SELECT * FROM reminders WHERE id = ?').get(id) as unknown as Row | undefined
  return row && record(row)
}

/** What is still to come, soonest first. A robot sees its own and the ones for every robot. */
export function pendingReminders(opts: { robotId?: string | null; kind?: ReminderKind } = {}): Reminder[] {
  const rows = useDb().prepare("SELECT * FROM reminders WHERE status = 'pending' ORDER BY due_at").all() as unknown as Row[]
  return rows.map(record).filter((r) => (!opts.kind || r.kind === opts.kind) && (opts.robotId === undefined || opts.robotId === null || r.robotId === null || r.robotId === opts.robotId))
}

/** The last few that went off or were cancelled, for the portal. */
export function pastReminders(limit = 20): Reminder[] {
  return (useDb().prepare("SELECT * FROM reminders WHERE status != 'pending' ORDER BY COALESCE(fired_at, created_at) DESC LIMIT ?").all(limit) as unknown as Row[]).map(record)
}

export function cancelReminder(id: number): boolean {
  return useDb().prepare("UPDATE reminders SET status = 'cancelled' WHERE id = ? AND status = 'pending'").run(id).changes > 0
}

/**
 * Cancels by what was said: everything of a kind ("all"), the soonest ("next"), or the ones whose
 * words match ("the one about the dentist"). Returns what was cancelled.
 */
export function cancelMatching(robotId: string | null, kind: ReminderKind, which: string): Reminder[] {
  const pending = pendingReminders({ robotId, kind })
  let hit: Reminder[]
  if (which === 'all') hit = pending
  else if (which === 'next' || !which) hit = pending.slice(0, 1)
  else {
    const words = which.toLowerCase().split(/\s+/).filter((w) => w.length > 2)
    hit = pending.filter((r) => words.some((w) => r.text.toLowerCase().includes(w)))
  }
  for (const r of hit) cancelReminder(r.id)
  return hit
}

export function updateReminder(id: number, patch: { text?: string; dueAt?: Date; repeat?: Repeat }): Reminder | undefined {
  const r = getReminder(id)
  if (!r) return undefined
  useDb()
    .prepare("UPDATE reminders SET text = ?, due_at = ?, repeat = ?, status = 'pending' WHERE id = ?")
    .run((patch.text ?? r.text).trim().slice(0, 200), (patch.dueAt ?? new Date(r.dueAt)).toISOString(), patch.repeat ?? r.repeat, id)
  return getReminder(id)
}

/**
 * A reminder or alarm changed by hand. `wall`: the date and time as the robots' clocks show them. One
 * that repeats goes to the first such day from there on. Null when that moment has passed.
 */
export function editReminder(id: number, patch: { text?: string; wall?: Date; repeat?: Repeat }): Reminder | null {
  const r = getReminder(id)
  if (!r) return null
  const repeat = patch.repeat ?? r.repeat
  const wall = nextRepeat(patch.wall ?? toWallClock(new Date(r.dueAt)), repeat, toWallClock(new Date()))
  const dueAt = fromWallClock(wall)
  if (dueAt.getTime() <= Date.now()) return null
  return updateReminder(id, { text: patch.text, dueAt, repeat }) ?? null
}

/**
 * Everything that has come due. Each is marked done, or moved on to its next time when it repeats,
 * before it is handed back, so nothing goes off twice.
 */
export function takeDue(at = new Date()): Reminder[] {
  const rows = useDb().prepare("SELECT * FROM reminders WHERE status = 'pending' AND due_at <= ? ORDER BY due_at").all(at.toISOString()) as unknown as Row[]
  const due = rows.map(record)
  for (const r of due) {
    if (r.repeat) {
      const next = fromWallClock(nextRepeat(toWallClock(new Date(r.dueAt)), r.repeat, toWallClock(at)))
      useDb().prepare('UPDATE reminders SET due_at = ?, fired_at = ? WHERE id = ?').run(next.toISOString(), at.toISOString(), r.id)
    } else {
      useDb().prepare("UPDATE reminders SET status = 'done', fired_at = ? WHERE id = ?").run(at.toISOString(), r.id)
    }
  }
  return due
}

/** The reminder or alarm that went off most recently for this robot (to snooze it). */
export function lastFired(robotId: string | null, withinMs = 15 * 60_000): Reminder | undefined {
  const since = new Date(Date.now() - withinMs).toISOString()
  const rows = useDb().prepare("SELECT * FROM reminders WHERE fired_at >= ? AND kind != 'timer' ORDER BY fired_at DESC").all(since) as unknown as Row[]
  return rows.map(record).find((r) => r.robotId === null || robotId === null || r.robotId === robotId)
}

// --- lists ----------------------------------------------------------------------------------------

export interface ListItem { id: number; list: string; text: string; done: boolean; createdAt: string }
interface ListRow { id: number; list: string; text: string; done: number; created_at: string }
const item = (r: ListRow): ListItem => ({ id: r.id, list: r.list, text: r.text, done: Boolean(r.done), createdAt: r.created_at })

export const listNames: Record<string, string> = { shopping: 'shopping list', todo: 'to-do list' }

export function listItems(list?: string, includeDone = false): ListItem[] {
  const rows = (list ? useDb().prepare('SELECT * FROM list_items WHERE list = ? ORDER BY id').all(list) : useDb().prepare('SELECT * FROM list_items ORDER BY id').all()) as unknown as ListRow[]
  return rows.map(item).filter((i) => includeDone || !i.done)
}

export function addListItems(list: string, texts: string[]): ListItem[] {
  const out: ListItem[] = []
  for (const text of texts.map((t) => t.trim().slice(0, 120)).filter(Boolean)) {
    const result = useDb().prepare('INSERT INTO list_items (list, text, created_at) VALUES (?, ?, ?)').run(list, text, now())
    out.push({ id: Number(result.lastInsertRowid), list, text, done: false, createdAt: now() })
  }
  return out
}

export function setListItem(id: number, done: boolean): void {
  useDb().prepare('UPDATE list_items SET done = ? WHERE id = ?').run(done ? 1 : 0, id)
}

export function removeListItem(id: number): void {
  useDb().prepare('DELETE FROM list_items WHERE id = ?').run(id)
}

/** Takes things off a list by what was said ("milk"). Returns what went. */
export function removeFromList(list: string, said: string): ListItem[] {
  const hit = matchListItems(listItems(list), said)
  for (const i of hit) removeListItem(i.id)
  return hit
}

const smallWords = new Set(['the', 'and', 'for', 'some', 'with', 'from', 'that', 'this', 'my', 'our', 'a', 'an', 'to', 'of', 'on', 'in'])
/** Which things on a list someone means by "the milk": the exact one, else those with every word, else those with any. */
export function matchListItems<T extends { text: string }>(items: T[], said: string): T[] {
  const wanted = said.toLowerCase().trim()
  const exact = items.filter((i) => i.text.toLowerCase() === wanted)
  if (exact.length) return exact
  const words = wanted.split(/\s+/).filter((w) => w.length > 1 && !smallWords.has(w))
  if (!words.length) return []
  const has = (i: T, w: string) => new RegExp(`\\b${w.replace(/[^\w'-]/g, '')}`).test(i.text.toLowerCase())
  const all = items.filter((i) => words.every((w) => has(i, w)))
  return all.length ? all : items.filter((i) => words.some((w) => w.length > 2 && has(i, w)))
}

export function clearList(list: string): number {
  return Number(useDb().prepare('DELETE FROM list_items WHERE list = ?').run(list).changes)
}

// --- things to remember ---------------------------------------------------------------------------

export interface Memory { id: number; text: string; createdAt: string }

export function memories(): Memory[] {
  return (useDb().prepare('SELECT * FROM memories ORDER BY id').all() as unknown as { id: number; text: string; created_at: string }[]).map((r) => ({ id: r.id, text: r.text, createdAt: r.created_at }))
}

export function addMemory(text: string): Memory {
  // The Memory page's rules apply (nothing twice, a limit of a few hundred): see memory.ts.
  const kept = keepMemory(text)
  return { id: kept?.id ?? 0, text: text.trim(), createdAt: kept?.createdAt ?? now() }
}

export function removeMemory(id: number): void {
  useDb().prepare('DELETE FROM memories WHERE id = ?').run(id)
}

/** Forgets by what was said; "everything" (or nothing said) with `all` clears the lot, otherwise the last one. */
export function forgetMemories(said: string, all = false, careful = false): Memory[] {
  const list = memories()
  let hit: Memory[]
  if (all) hit = list
  else if (!said) hit = list.slice(-1)
  else if (careful) {
    // Asked for by the AI, in its own words, with nobody to check: the one fact that holds the
    // most of those words (as whole words), and only if it holds most of them.
    const words = [...new Set(said.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['the', 'and', 'that', 'their', 'they', 'his', 'her', 'your', 'you', 'has', 'have', 'was', 'are', 'for', 'with', 'about', 'name', 'called'].includes(w)))]
    const scored = list.map((m) => {
      const has = new Set(m.text.toLowerCase().split(/[^a-z0-9]+/))
      return { m, n: words.filter((w) => has.has(w)).length }
    }).sort((a, b) => b.n - a.n || b.m.id - a.m.id)
    const best = scored[0]
    hit = best && best.n > 0 && best.n >= Math.ceil(words.length / 2) ? [best.m] : []
  } else {
    const words = said.toLowerCase().split(/\s+/).filter((w) => w.length > 2)
    hit = list.filter((m) => words.some((w) => m.text.toLowerCase().includes(w)))
  }
  for (const m of hit) removeMemory(m.id)
  return hit
}
