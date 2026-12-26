import { withNext } from '../../utils/dates'
import { allMemories, diaryLines, MEMORY_LIMIT } from '../../utils/memory'

// Everything the robot keeps about its owner: what it was told, what it picked up, and its diary.
export default defineEventHandler(() => {
  const { chat } = getSettings()
  return { memories: allMemories().reverse().map(withNext), diary: diaryLines(chat.diaryDays), limit: MEMORY_LIMIT, learn: chat.learn, diaryOn: chat.diary, diaryDays: chat.diaryDays }
})
