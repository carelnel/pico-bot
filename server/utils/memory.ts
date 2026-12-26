// What the robot keeps about its owner from one day to the next:
//   - things it was told to remember ("remember that my sister is called Anna"),
//   - things it picked up by itself in conversation (when that is switched on),
//   - a diary: a line or two about each conversation, kept for a while and then dropped.
// All of it is listed on the portal's Memory page, where every line can be changed or deleted.
//
// Every fact has a category, and a fact with a date in it ("Anna's birthday is on the 14th of August")
// has that date beside it, so it can be found by it and brought up when it comes round (dates.ts).
import type { DatabaseSync } from 'node:sqlite'
import { zonedDate } from '../../shared/clock'
import type { FactDate, Topic } from '../../shared/facts'
import { dateIn, dateLabel, daysBetween, fallsIn, isTopic, nextTime, periodIn, spokenDay, topicAsked, topicOf, worthReminding } from '../../shared/facts'
import { kvGet, kvSet, now, useDb } from './db'
import { getSettings, timeZone, updateSection } from './settings'

export type MemoryKind = 'told' | 'learned'

export interface Remembered {
  id: number
  text: string
  kind: MemoryKind
  createdAt: string
  topic: Topic
  /** The date in it, if it has one. */
  date: FactDate | null
  /** Whether the robot brings the date up by itself. */
  remind: boolean
  /** When it did, newest last. */
  told: Told[]
}

/** How far ahead of the day it is brought up. */
export type Stage = 'week' | 'before' | 'day'
/** One time a date was brought up. */
export interface Told {
  /** The day it was about, YYYY-MM-DD, and how far ahead. */
  on: string
  stage: Stage
  at: string
  /** '' when no robot could say it, and it went to a phone. */
  robotId: string
  /** Said again when nobody seemed to be there the first time. */
  tries: number
  /** When someone was there for it: they asked, answered, or touched the robot. */
  seen: string | null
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
    // 'sorted' is 0 for a fact that has not been looked at for its category and date yet.
    for (const [name, type] of [['topic', 'TEXT'], ['month', 'INTEGER'], ['day', 'INTEGER'], ['year', 'INTEGER'], ['repeat', 'TEXT'], ['remind', 'INTEGER NOT NULL DEFAULT 0'], ['reminded', 'TEXT'], ['sorted', 'INTEGER NOT NULL DEFAULT 0']] as const) {
      if (!columns.includes(name)) d.exec(`ALTER TABLE memories ADD COLUMN ${name} ${type}`)
    }
    prepared = d
    sortOld(d)
  }
  return d
}

/** Facts from before memory had categories and dates get theirs, and birthdays that were kept apart move in. */
function sortOld(d: DatabaseSync): void {
  for (const r of d.prepare('SELECT * FROM memories WHERE sorted = 0').all() as unknown as Row[]) {
    const date = dateIn(r.text, onDay(r.created_at))
    write(r.id, { text: r.text, topic: topicOf(r.text, date), date, remind: worthReminding(r.text, date) && !ownBirthday(r.text, date) })
  }
  const kept = kvGet<{ name: string; month: number; day: number }[]>('birthdays', [])
  if (kept.length) {
    kvSet('birthdays', [])
    for (const b of kept) keepMemory(`${b.name}'s birthday is on ${spokenDate(b.month, b.day)}.`, 'told')
  }
}

/** Makes the memory ready again after its table was filled from outside (a backup put back). */
export function memoryReplaced(): void {
  prepared = null
  db()
}

const spokenDate = (month: number, day: number) => {
  const nth = day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th'
  return `the ${day}${nth} ${spokenDay(month, 1).replace(/^the first /, '')}`
}
export const birthdayFact = (name: string, month: number, day: number): string => `${name.replace(/^./, (c) => c.toUpperCase())}'s birthday is on ${spokenDate(month, day)}.`

export const wallNow = (): Date => zonedDate(timeZone())
/** The robots' own calendar day of a moment. */
const onDay = (iso: string): Date => zonedDate(timeZone(), new Date(iso))

/** The owner's own birthday: that is celebrated (Quirks & habits), not a thing to be reminded of. */
function ownBirthday(text: string, date: FactDate | null): boolean {
  if (date?.repeat !== 'yearly') return false
  const { label } = dateLabel(text, { owner: getSettings().ai.ownerName, known: true })
  return label === 'your birthday'
}

type Row = { id: number; text: string; kind: string | null; created_at: string; topic: string | null; month: number | null; day: number | null; year: number | null; repeat: FactDate['repeat'] | null; remind: number; reminded: string | null }
function fromRow(r: Row): Remembered {
  let told: Told[] = []
  try {
    told = r.reminded ? (JSON.parse(r.reminded) as Told[]) : []
  } catch { /* starts afresh */ }
  return {
    id: r.id, text: r.text, kind: r.kind === 'learned' ? 'learned' : 'told', createdAt: r.created_at,
    topic: isTopic(r.topic) ? r.topic : 'other',
    date: r.month && r.repeat ? { month: r.month, day: r.day, year: r.year, repeat: r.repeat } : null,
    remind: Boolean(r.remind) && Boolean(r.month && r.day),
    told,
  }
}

interface Sorted { text: string; topic: Topic; date: FactDate | null; remind: boolean }
function write(id: number, f: Sorted): void {
  const d = f.date
  useDb().prepare('UPDATE memories SET text = ?, topic = ?, month = ?, day = ?, year = ?, repeat = ?, remind = ?, sorted = 1 WHERE id = ?')
    .run(f.text, f.topic, d?.month ?? null, d?.day ?? null, d?.year ?? null, d?.repeat ?? null, f.remind ? 1 : 0, id)
}

/** A new fact, looked at: its category (the AI may have said which), its date, and whether that is worth a reminder. */
function sortNew(text: string, topic?: Topic): Sorted {
  const date = dateIn(text, wallNow())
  const own = ownBirthday(text, date)
  // Told its owner's birthday: that is the one it celebrates.
  if (own && date?.day && !getSettings().quirks.ownerBirthday) updateSection('quirks', { ownerBirthday: `${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}` })
  const guess = topicOf(text, date)
  return { text, topic: guess === 'dates' ? guess : topic ?? guess, date, remind: worthReminding(text, date) && !own }
}

/** What a yearly fact is the date of ("your aunt's birthday"), so that a corrected date replaces the old one. */
function yearlyLabel(text: string, date: FactDate | null): string | null {
  if (date?.repeat !== 'yearly') return null
  const { label, noun } = dateLabel(text, { owner: getSettings().ai.ownerName, known: true })
  return noun ? label.toLowerCase() : null
}

export function getMemory(id: number): Remembered | undefined {
  const r = db().prepare('SELECT * FROM memories WHERE id = ?').get(id) as unknown as Row | undefined
  return r && fromRow(r)
}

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
export function keepMemory(text: string, kind: MemoryKind = 'told', topic?: Topic): Remembered | null {
  const tidy = text.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (tidy.length < 3) return null
  const words = keyWords(tidy)
  const key = plain(tidy)
  const sorted = sortNew(tidy, topic)
  const yearly = yearlyLabel(tidy, sorted.date)
  const replace = (m: Remembered): Remembered => {
    // (A reminder that was switched off by hand stays off.)
    const remind = m.date?.day && !m.remind && worthReminding(m.text, m.date) ? false : sorted.remind
    write(m.id, { ...sorted, remind })
    db().prepare('UPDATE memories SET kind = ? WHERE id = ?').run(m.kind === 'told' ? 'told' : kind, m.id)
    return getMemory(m.id)!
  }
  for (const m of allMemories()) {
    const theirs = keyWords(m.text)
    if (plain(m.text) === key) return null
    // "Anna is my sister" after "my sister Anna lives in Leeds": already known.
    if (words.length >= 2 && words.every((w) => theirs.includes(w))) return null
    // The new one says the same and more: it takes the old one's place.
    if (theirs.length >= 2 && theirs.every((w) => words.includes(w))) return replace(m)
    // The same birthday on another day: it was put right.
    if (yearly && yearlyLabel(m.text, m.date) === yearly) return replace(m)
  }
  const result = db().prepare('INSERT INTO memories (text, created_at, kind) VALUES (?, ?, ?)').run(tidy, now(), kind)
  const id = Number(result.lastInsertRowid)
  write(id, sorted)
  // Past the limit the oldest things it picked up by itself go first, then the oldest of all.
  const extra = allMemories().length - MEMORY_LIMIT
  if (extra > 0) db().prepare("DELETE FROM memories WHERE id IN (SELECT id FROM memories ORDER BY (kind = 'told'), id LIMIT ?)").run(extra)
  return { id, ...sorted, kind, createdAt: now(), told: [] }
}

/**
 * Changes a fact. New words are looked at again, unless its category or date was set by hand: what
 * the rules would not have come up with themselves is left as it is.
 */
export function editMemory(id: number, patch: { text?: string; topic?: Topic; date?: FactDate | null; remind?: boolean }): Remembered | undefined {
  const m = getMemory(id)
  if (!m) return undefined
  const next: Sorted = { text: m.text, topic: m.topic, date: m.date, remind: m.remind }
  const text = patch.text?.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (text && text !== m.text) {
    const was = dateIn(m.text, onDay(m.createdAt))
    const is = dateIn(text, wallNow())
    const byHand = !sameDate(was, m.date)
    next.text = text
    if (is && !sameDate(is, was)) {
      next.date = is
      // A reminder switched off by hand stays off.
      if (!m.date || m.remind || !worthReminding(m.text, m.date)) next.remind = worthReminding(text, is) && !ownBirthday(text, is)
    } else if (!is && !byHand) next.date = null
    if (m.topic === topicOf(m.text, m.date)) next.topic = topicOf(text, next.date)
  }
  if (patch.date !== undefined) {
    next.date = patch.date
    if (!sameDate(patch.date, m.date)) next.remind = worthReminding(next.text, patch.date) && !ownBirthday(next.text, patch.date)
  }
  if (patch.topic) next.topic = patch.topic
  if (patch.remind !== undefined) next.remind = patch.remind
  if (!next.date?.day) next.remind = false
  // Asked to bring up something that has been: then every year on that day.
  if (patch.remind && next.date && !nextTime(next.date, wallNow())) next.date = { ...next.date, repeat: 'yearly' }
  write(id, next)
  return getMemory(id)
}
const sameDate = (a: FactDate | null, b: FactDate | null) => a === b || Boolean(a && b && a.month === b.month && a.day === b.day && a.year === b.year && a.repeat === b.repeat)

export function saveTold(id: number, told: Told[]): void {
  db().prepare('UPDATE memories SET reminded = ? WHERE id = ?').run(JSON.stringify(told.slice(-9)), id)
}

/** A dated fact by what it is called: "my aunt's birthday", "the school play". */
export function findDated(said: string): { fact: Remembered; next: Date } | null {
  const listener = { owner: getSettings().ai.ownerName, known: true }
  const wanted = keyWords(dateLabel(said, listener).label).sort().join(' ')
  if (!wanted) return null
  for (const fact of allMemories().reverse()) {
    const next = nextTime(fact.date, wallNow())
    if (next && keyWords(dateLabel(fact.text, listener, onDay(fact.createdAt)).label).sort().join(' ') === wanted) return { fact, next }
  }
  return null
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
  const topic = topicAsked(heard)
  const span = spanIn(heard)
  const today = wallNow()
  const scored = all.map((m, i) => {
    const theirs = keyWords(m.text)
    const shared = words.filter((w) => theirs.some((t) => t === w || (w.length > 4 && (t.startsWith(w) || w.startsWith(t))))).length
    const next = nextTime(m.date, today)
    // The days or the category it is about, and whatever is coming up soon.
    const fits = (span && m.date && fallsIn(m.date, span) ? 25 : 0) + (topic === m.topic ? 15 : 0) + (next && daysBetween(today, next) <= 7 ? 8 : 0)
    return { m, score: shared * 10 + fits + (m.kind === 'told' ? 2 : 0) + i / all.length }
  })
  const chosen = scored.sort((a, b) => b.score - a.score).slice(0, most).map((s) => s.m)
  return chosen.sort((a, b) => a.id - b.id)
}

/** The days somewhere in a sentence ("so what is it that happens in August then?"). */
function spanIn(heard: string): { from: Date; to: Date } | null {
  const words = heard.toLowerCase().replace(/[^\w\s'-]/g, ' ').split(/\s+/).filter(Boolean)
  for (let n = 5; n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const p = periodIn(words.slice(i, i + n).join(' '), wallNow())
      if (p && p.label !== 'Coming up') return p
    }
  }
  return null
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
