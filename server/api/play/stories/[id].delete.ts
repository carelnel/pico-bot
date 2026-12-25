import { removeOwnStory } from '../../../utils/play'

// Removes one of your own stories. The ones it came with stay.
export default defineEventHandler((event) => {
  if (!removeOwnStory(getRouterParam(event, 'id')!)) throw createError({ statusCode: 404, statusMessage: 'That story isn\'t one of yours.' })
  return { ok: true }
})
