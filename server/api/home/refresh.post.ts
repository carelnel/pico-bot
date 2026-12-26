import { HomeError, homeOverview, refreshHome } from '../../utils/home'

// Looks for new devices right now.
export default defineEventHandler(async () => {
  try {
    await refreshHome()
  } catch (error) {
    if (error instanceof HomeError) throw createError({ statusCode: 502, statusMessage: error.message })
    throw error
  }
  return homeOverview()
})
