import { z } from 'zod'
import { clearDiary, clearMemories } from '../../utils/memory'

// Wipes its memory: everything, only what it picked up by itself, or only the diary.
export default defineEventHandler((event) => {
  const what = z.enum(['all', 'learned', 'diary']).catch('all').parse(getQuery(event).what)
  const removed = { memories: 0, diary: 0 }
  if (what === 'all' || what === 'learned') removed.memories = clearMemories(what === 'learned' ? 'learned' : undefined)
  if (what === 'all' || what === 'diary') removed.diary = clearDiary()
  return removed
})
