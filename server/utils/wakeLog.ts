// Every time a wake word fired: how sure it was, what was said after it, and whether it was meant.
import type { DatabaseSync } from 'node:sqlite'
import type { WakeEntry } from '../../shared/wakeLog'
import { now, useDb } from './db'

const KEEP = 300

let prepared: DatabaseSync | null = null
function db(): DatabaseSync {
  const d = useDb()
  if (prepared !== d) {
    d.exec(`CREATE TABLE IF NOT EXISTS wakes (id INTEGER PRIMARY KEY AUTOINCREMENT, robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE, at TEXT NOT NULL, engine TEXT NOT NULL, word TEXT NOT NULL, score REAL, heard_word TEXT, heard TEXT, mark TEXT);
      CREATE INDEX IF NOT EXISTS wakes_robot ON wakes(robot_id, id DESC)`)
    prepared = d
  }
  return d
}

interface Row { id: number; robot_id: string; at: string; engine: WakeEntry['engine']; word: string; score: number | null; heard_word: string | null; heard: string | null; mark: WakeEntry['mark'] }
const entry = (r: Row): WakeEntry => ({ id: r.id, robotId: r.robot_id, at: r.at, engine: r.engine, word: r.word, score: r.score, heardWord: r.heard_word, heard: r.heard, mark: r.mark })

export function noteWake(w: { robotId: string; engine: WakeEntry['engine']; word: string; score?: number | null; heardWord?: string | null }): number {
  const id = Number(db().prepare('INSERT INTO wakes (robot_id, at, engine, word, score, heard_word) VALUES (?, ?, ?, ?, ?, ?)').run(w.robotId, now(), w.engine, w.word, w.score ?? null, w.heardWord ?? null).lastInsertRowid)
  if (id % 20 === 0) db().prepare('DELETE FROM wakes WHERE robot_id = ? AND id NOT IN (SELECT id FROM wakes WHERE robot_id = ? ORDER BY id DESC LIMIT ?)').run(w.robotId, w.robotId, KEEP)
  return id
}

/** The word was at its clearest a moment after it woke the robot. */
export function wakePeak(id: number, score: number): void {
  db().prepare('UPDATE wakes SET score = MAX(COALESCE(score, 0), ?) WHERE id = ?').run(score, id)
}

/** What was said after it ('' for nothing at all). */
export function wakeHeard(id: number, heard: string): void {
  db().prepare('UPDATE wakes SET heard = ? WHERE id = ?').run(heard.slice(0, 300), id)
}

export function wakeEntries(robotId: string, limit = KEEP): WakeEntry[] {
  return (db().prepare('SELECT * FROM wakes WHERE robot_id = ? ORDER BY id DESC LIMIT ?').all(robotId, limit) as unknown as Row[]).map(entry)
}

export function markWake(id: number, mark: WakeEntry['mark']): WakeEntry | null {
  db().prepare('UPDATE wakes SET mark = ? WHERE id = ?').run(mark, id)
  const row = db().prepare('SELECT * FROM wakes WHERE id = ?').get(id) as unknown as Row | undefined
  return row ? entry(row) : null
}

/** Starts the list afresh, for one robot or for all of them. */
export function clearWakes(robotId?: string): number {
  return Number((robotId ? db().prepare('DELETE FROM wakes WHERE robot_id = ?').run(robotId) : db().prepare('DELETE FROM wakes').run()).changes)
}

const minutesAgo = (w: WakeEntry) => (Date.now() - Date.parse(w.at)) / 60_000

/**
 * "That wasn't me", said to the robot: which wake-up is meant? Usually the last one. But somebody
 * who first calls it by its name to say so means the one before that: one nobody answered, or one it
 * replied to just now. False when it hasn't woken lately.
 */
export function notMe(robotId: string, said: string, dry = false): boolean {
  const [last, before] = wakeEntries(robotId, 2)
  if (!last || minutesAgo(last) > 10) return false
  const calledToSaySo = last.heard === said && before && !before.mark && minutesAgo(before) < (before.heard ? 1.5 : 5)
  if (!dry) markWake((calledToSaySo ? before : last).id, 'false')
  return true
}
