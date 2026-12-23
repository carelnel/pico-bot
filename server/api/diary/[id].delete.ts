import { removeDiary } from '../../utils/memory'

// Takes one line out of the robot's diary.
export default defineEventHandler((event) => {
  removeDiary(Number(getRouterParam(event, 'id')))
  return { ok: true }
})
