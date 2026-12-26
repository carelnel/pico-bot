// What is kept beside each conversation about how its answer came to be, and the list of sentences
// that went wrong, which is read out of it.
import type { DatabaseSync } from 'node:sqlite'
import type { TalkTrace } from '../../shared/why'
import { normalizeHeard } from '../../shared/commands'
import { distance } from '../../shared/hearing'
import { understand } from '../../shared/understand'
import { kvGet, kvSet, now, parseJson, useDb } from './db'
import { matchOwn } from './own'
import { settingsFor } from './settings'

// Like the diary (memory.ts), this brings its own table along. A conversation that is deleted takes
// its line here with it.
let prepared: DatabaseSync | null = null
function db(): DatabaseSync {
  const d = useDb()
  if (prepared !== d) {
    d.exec('CREATE TABLE IF NOT EXISTS talk_traces (conversation_id INTEGER PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE, trace TEXT NOT NULL)')
    prepared = d
  }
  return d
}

export function keepTrace(conversationId: number, trace: TalkTrace): void {
  db().prepare('INSERT OR REPLACE INTO talk_traces (conversation_id, trace) VALUES (?, ?)').run(conversationId, JSON.stringify(trace))
}

export function tracesOf(ids: number[]): Map<number, TalkTrace> {
  if (!ids.length) return new Map()
  const rows = db().prepare(`SELECT conversation_id AS id, trace FROM talk_traces WHERE conversation_id IN (${ids.map(() => '?').join(',')})`).all(...ids) as unknown as { id: number; trace: string }[]
  return new Map(rows.flatMap((r) => {
    const trace = parseJson<TalkTrace | null>(r.trace, null)
    return trace ? [[r.id, trace] as const] : []
  }))
}

// --- what it didn't understand ------------------------------------------------------------------------

export type UnclearReason = 'no_ai' | 'couldnt' | 'ai_lost' | 'again'
export interface Unclear {
  /** The sentence as it was last heard. */
  phrase: string
  reason: UnclearReason
  times: number
  lastAt: string
  /** What the robot said to it. */
  reply: string
  robotId: string
  /** More about why, when it is known ("no key"). */
  detail?: string
}

const HIDDEN = 'unclear-hidden'
/** The AI saying that it is lost, at the start of its answer. */
const lost = /^\W*(?:(?:sorry|hmm+|oh|uh|oops|apologies|i'?m sorry|i'?m afraid|pardon)\b[\s,.!…]*(?:but )?)*(?:i (?:didn'?t|did not|don'?t|do not|couldn'?t|could not) (?:quite |really )?(?:catch|understand|follow|get|make (?:any )?sense of) (?:that|you|what|it)\b|i'?m not (?:quite )?sure what you (?:mean|said|meant)|could you (?:say|repeat) (?:that|it) again)/i

const plain = (text: string) => normalizeHeard(text)
/** Nearly the same sentence, as somebody says it who wasn't understood the first time. */
function sameAgain(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5) return a === b
  return distance(a, b) <= Math.floor(Math.max(a.length, b.length) * 0.25)
}

/** The sentences of the last days that got no good answer, most frequent first. */
export function unclearPhrases(days = 7): Unclear[] {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const rows = db().prepare('SELECT c.id, c.robot_id, c.heard, c.reply, c.created_at, t.trace FROM conversations c LEFT JOIN talk_traces t ON t.conversation_id = c.id WHERE c.created_at >= ? ORDER BY c.robot_id, c.id').all(since) as unknown as { id: number; robot_id: string; heard: string; reply: string; created_at: string; trace: string | null }[]
  const hidden = kvGet<Record<string, string>>(HIDDEN, {})
  const found = new Map<string, Unclear>()
  rows.forEach((r, i) => {
    const t = parseJson<TalkTrace | null>(r.trace, null)
    // Conversations from before this was kept say nothing about why.
    if (!t || !r.heard.trim()) return
    const key = plain(r.heard)
    if (!key) return
    const next = rows[i + 1]
    const again = t.by === 'ai' && next?.robot_id === r.robot_id && Date.parse(next.created_at) - Date.parse(r.created_at) < 60_000 && sameAgain(key, plain(next.heard))
    const reason: UnclearReason | null = t.by === 'system' ? 'no_ai' : t.confused ? 'couldnt' : t.by === 'ai' && lost.test(r.reply) ? 'ai_lost' : again ? 'again' : null
    if (!reason || (hidden[key] && r.created_at <= hidden[key])) return
    const known = found.get(key)
    if (known) Object.assign(known, { times: known.times + 1, ...(r.created_at > known.lastAt ? { phrase: r.heard, reason, lastAt: r.created_at, reply: r.reply, robotId: r.robot_id, detail: t.problem } : {}) })
    else found.set(key, { phrase: r.heard, reason, times: 1, lastAt: r.created_at, reply: r.reply, robotId: r.robot_id, detail: t.problem })
  })
  return [...found.values()]
    // What has a command by now is solved. (One that is a command but couldn't be done stays.)
    .filter((u) => {
      const { ai, chat } = settingsFor(u.robotId)
      if (matchOwn(u.phrase, ai.robotName)) return false
      return u.reason === 'couldnt' || !understand(u.phrase, { robotName: ai.robotName, corrections: chat.corrections })
    })
    .sort((a, b) => b.times - a.times || b.lastAt.localeCompare(a.lastAt))
    .slice(0, 60)
}

/** Takes a sentence off the list. Said again later, it comes back. */
export function hideUnclear(phrase: string): void {
  const hidden = { ...kvGet<Record<string, string>>(HIDDEN, {}), [plain(phrase)]: now() }
  // Conversations older than the list looks back don't need their note any more.
  const old = new Date(Date.now() - 31 * 86_400_000).toISOString()
  kvSet(HIDDEN, Object.fromEntries(Object.entries(hidden).filter(([, at]) => at > old).slice(-300)))
}
