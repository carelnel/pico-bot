import { strToU8, zipSync } from 'fflate'
import { filledTests } from '../../utils/boardtests'

// All the board tests in one download.
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const tests = await filledTests(String(q.board ?? ''), typeof q.pins === 'string' ? q.pins : undefined)
  setHeader(event, 'content-type', 'application/zip')
  setHeader(event, 'content-disposition', 'attachment; filename="pico-bot-board-tests.zip"')
  return zipSync(Object.fromEntries(tests.map((t) => [`pico-bot-board-tests/${t.file}.py`, strToU8(t.source)])), { level: 6 })
})
