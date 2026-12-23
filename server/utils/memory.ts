// What the robot keeps about its owner from one day to the next:
//   - things it was told to remember ("remember that my sister is called Anna"),
//   - things it picked up by itself in conversation (when that is switched on),
//   - a diary: a line or two about each conversation, kept for a while and then dropped.
// All of it is listed on the portal's Memory page, where every line can be changed or deleted.
import type { DatabaseSync } from 'node:sqlite'
import { now, useDb } from './db'

export type MemoryKind = 'told' | 'learned'

export interface Remembered {
  id: number
  text: string
  kind: MemoryKind
  createdAt: string
}

export interface DiaryLine {
  id: number
  /** The local day it is about, YYYY-MM-DD. */
  day: string
  text: string
  createdAt: string
}

/** The most it keeps. The AI is only shown the ones that matter for what was said. */
export const MEMORY_LIMIT = 300

// The extra column and the diary table are added here, the first time memory is used, so that this
// file brings its own storage with it (the list of migrations in db.ts stays as it is).
let prepared: DatabaseSync | null = null
function db(): DatabaseSync {
  const d = useDb()
  if (prepared !== d) {
    const columns = (d.prepare('PRAGMA table_info(memories)').all() as unknown as { name: string }[]).map((c) => c.name)
    if (!columns.includes('kind')) d.exec("ALTER TABLE memories ADD COLUMN kind TEXT NOT NULL DEFAULT 'told'")
    d.exec('CREATE TABLE IF NOT EXISTS diary (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL)')
    prepared = d
  }
  return d
}

type Row = { id: number; text: string; kind: string | null; created_at: string }
const fromRow = (r: Row): Remembered => ({ id: r.id, text: r.text, kind: r.kind === 'learned' ? 'learned' : 'told', createdAt: r.created_at })

export function allMemories(): Remembered[] {
  return (db().prepare('SELECT * FROM memories ORDER BY id').all() as unknown as Row[]).map(fromRow)
}

const small = new Set(['the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'has', 'are', 'was', 'were', 'you', 'your', 'my', 'mine', 'his', 'her', 'their', 'our', 'what', 'when', 'where', 'who', 'how', 'why', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'about', 'tell', 'know', 'remember', 'think', 'like', 'likes', 'called', 'name', 'named', 'is', 'it', 'its', 'a', 'an', 'of', 'to', 'in', 'on', 'at', 'i', 'me', 'do', 'be', 'so', 'or', 'not', 'they', 'he', 'she', 'we', 'owner'])
/** The words of a sentence that say what it is about. */
export function keyWords(text: string): string[] {
  return [...new Set(text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).map((w) => w.replace(/'s$|^'|'$/g, '')).filter((w) => w.length > 1 && !small.has(w)))]
}

const plain = (text: string) => keyWords(text).sort().join(' ')

/**
 * Keeps a fact. One it already has (the same words, in any order) is not kept twice, and a longer
 * version of a fact replaces the shorter one. Returns null when nothing new was kept.
 */
export function keepMemory(text: string, kind: MemoryKind = 'told'): Remembered | null {
  const tidy = text.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (tidy.length < 3) return null
  const words = keyWords(tidy)
  const key = plain(tidy)
  for (const m of allMemories()) {
    const theirs = keyWords(m.text)
    if (plain(m.text) === key) return null
    // "Anna is my sister" after "my sister Anna lives in Leeds": already known.
    if (words.length >= 2 && words.every((w) => theirs.includes(w))) return null
    // The new one says the same and more: it takes the old one's place.
    if (theirs.length >= 2 && theirs.every((w) => words.includes(w))) {
      db().prepare('UPDATE memories SET text = ?, kind = ? WHERE id = ?').run(tidy, m.kind === 'told' ? 'told' : kind, m.id)
      return { ...m, text: tidy }
    }
  }
  const result = db().prepare('INSERT INTO memories (text, created_at, kind) VALUES (?, ?, ?)').run(tidy, now(), kind)
  // Past the limit the oldest things it picked up by itself go first, then the oldest of all.
  const extra = allMemories().length - MEMORY_LIMIT
  if (extra > 0) db().prepare("DELETE FROM memories WHERE id IN (SELECT id FROM memories ORDER BY (kind = 'told'), id LIMIT ?)").run(extra)
  return { id: Number(result.lastInsertRowid), text: tidy, kind, createdAt: now() }
}

export function editMemory(id: number, text: string): void {
  db().prepare('UPDATE memories SET text = ? WHERE id = ?').run(text.replace(/\s+/g, ' ').trim().slice(0, 300), id)
}

export function clearMemories(kind?: MemoryKind): number {
  return Number((kind ? db().prepare('DELETE FROM memories WHERE kind = ?').run(kind) : db().prepare('DELETE FROM memories').run()).changes)
}

/**
 * The memories worth showing the AI for this sentence: everything while there is little, otherwise
 * the ones that share a word with what was said, then the newest.
 */
export function memoriesFor(heard: string, most = 40): Remembered[] {
  const all = allMemories()
  if (all.length <= most) return all
  const words = keyWords(heard)
  const scored = all.map((m, i) => {
    const theirs = keyWords(m.text)
    const shared = words.filter((w) => theirs.some((t) => t === w || (w.length > 4 && (t.startsWith(w) || w.startsWith(t))))).length
    return { m, score: shared * 10 + (m.kind === 'told' ? 2 : 0) + i / all.length }
  })
  const chosen = scored.sort((a, b) => b.score - a.score).slice(0, most).map((s) => s.m)
  return chosen.sort((a, b) => a.id - b.id)
}

// --- the diary ------------------------------------------------------------------------------------

export function addDiary(day: string, text: string): DiaryLine | null {
  const tidy = text.replace(/\s+/g, ' ').trim().slice(0, 500)
  if (!tidy) return null
  const result = db().prepare('INSERT INTO diary (day, text, created_at) VALUES (?, ?, ?)').run(day, tidy, now())
  return { id: Number(result.lastInsertRowid), day, text: tidy, createdAt: now() }
}

/** The diary, newest first. Lines older than `keepDays` are dropped on the way. */
export function diaryLines(keepDays?: number, limit = 400): DiaryLine[] {
  if (keepDays) {
    const cutoff = new Date(Date.now() - keepDays * 86_400_000).toISOString().slice(0, 10)
    db().prepare('DELETE FROM diary WHERE day < ?').run(cutoff)
  }
  return (db().prepare('SELECT * FROM diary ORDER BY day DESC, id DESC LIMIT ?').all(limit) as unknown as { id: number; day: string; text: string; created_at: string }[]).map((r) => ({ id: r.id, day: r.day, text: r.text, createdAt: r.created_at }))
}

export function removeDiary(id: number): void {
  db().prepare('DELETE FROM diary WHERE id = ?').run(id)
}

export function clearDiary(): number {
  return Number(db().prepare('DELETE FROM diary').run().changes)
}
