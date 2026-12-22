import { z } from 'zod'
import { useDb } from '../../utils/db'

// Forget what was said and done: conversations (which the AI also uses as its short-term memory),
// and optionally the list of commands. Reminders, lists and notes are not history and stay.
export default defineEventHandler((event) => {
  const q = z.object({ robotId: z.string().max(40).optional(), what: z.enum(['conversations', 'commands', 'all']).default('conversations') }).parse(getQuery(event))
  const db = useDb()
  const tables = q.what === 'all' ? ['conversations', 'commands', 'events', 'notifications'] : [q.what]
  let removed = 0
  for (const table of tables) {
    const r = q.robotId ? db.prepare(`DELETE FROM ${table} WHERE robot_id = ?`).run(q.robotId) : db.prepare(`DELETE FROM ${table}`).run()
    removed += Number(r.changes)
  }
  return { removed }
})
