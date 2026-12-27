import { z } from 'zod'
import { connectHome, HomeError, homeOverview } from '../../utils/home'

const body = z.object({ url: z.string().trim().max(300), token: z.string().trim().max(2000).default('') })

// Tries an address and a token, and keeps them when they work. Without a token the saved one is
// used, for the address it was saved with.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Send the address and the access token.' })
  try {
    await connectHome(parsed.data.url, parsed.data.token)
  } catch (error) {
    if (error instanceof HomeError) throw createError({ statusCode: error.why === 'address' || error.why === 'token' ? 400 : 502, statusMessage: error.message })
    throw error
  }
  return homeOverview()
})
