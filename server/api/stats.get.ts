import { useDb } from '../utils/db'
import { listRobots } from '../utils/robots'
import { exceptVirtual } from '../utils/virtual'

// A few numbers for fun: how long you've had it, how much you talk, what you ask most.
export default defineEventHandler(() => {
  const db = useDb()
  const one = (sql: string, ...args: (string | number)[]) => ((db.prepare(sql).get(...args) as { n: number } | undefined)?.n ?? 0)
  // What was tried out on a virtual robot is left out of every number here.
  const robots = listRobots('paired').filter((r) => !r.virtual)
  const real = exceptVirtual('robot_id')
  const first = robots.map((r) => Date.parse(r.firstSeen)).filter(Number.isFinite).sort((a, b) => a - b)[0]
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString()
  const chatty = db.prepare(`SELECT substr(created_at, 12, 2) AS hour, COUNT(*) AS n FROM conversations WHERE ${real} GROUP BY hour ORDER BY n DESC LIMIT 1`).get() as { hour: string; n: number } | undefined
  const asked = db.prepare(`SELECT lower(heard) AS heard, COUNT(*) AS n FROM conversations WHERE ${real} GROUP BY lower(heard) HAVING n > 1 ORDER BY n DESC LIMIT 3`).all() as { heard: string; n: number }[]
  return {
    days: first ? Math.max(1, Math.floor((Date.now() - first) / 86400_000) + 1) : 0,
    conversations: one(`SELECT COUNT(*) AS n FROM conversations WHERE ${real}`),
    conversationsWeek: one(`SELECT COUNT(*) AS n FROM conversations WHERE created_at >= ? AND ${real}`, weekAgo),
    words: one(`SELECT COALESCE(SUM(length(reply) - length(replace(reply, ' ', '')) + 1), 0) AS n FROM conversations WHERE ${real}`),
    timers: one("SELECT COUNT(*) AS n FROM reminders WHERE kind = 'timer'"),
    alarms: one("SELECT COUNT(*) AS n FROM reminders WHERE kind = 'alarm'"),
    reminders: one("SELECT COUNT(*) AS n FROM reminders WHERE kind = 'reminder'"),
    pats: one(`SELECT COUNT(*) AS n FROM events WHERE type = 'touch' AND ${real}`),
    songs: one(`SELECT COUNT(*) AS n FROM commands WHERE type = 'music' AND ${real}`),
    faces: one(`SELECT COUNT(*) AS n FROM commands WHERE type = 'expression' AND ${real}`),
    listItems: one('SELECT COUNT(*) AS n FROM list_items'),
    // Stored in UTC; the page turns it into your time.
    chattiestHourUtc: chatty ? Number(chatty.hour) : null,
    asked,
  }
})
