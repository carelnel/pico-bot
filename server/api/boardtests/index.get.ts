import { filledTests } from '../../utils/boardtests'

// The board tests for one board, ready to paste into Thonny: /api/boardtests?board=firebeetle2_s3
export default defineEventHandler((event) => {
  const q = getQuery(event)
  return filledTests(String(q.board ?? ''), typeof q.pins === 'string' ? q.pins : undefined)
})
