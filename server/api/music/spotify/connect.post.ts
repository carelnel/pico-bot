import { z } from 'zod'
import { MusicError, spotifyAuthUrl, spotifyFinish } from '../../../utils/music'

// Step one: { redirectUri } gives the Spotify address to open. Step two: { code } (or the whole
// address the browser ended up on) finishes it.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ redirectUri: z.string().url().max(200).optional(), code: z.string().max(2000).optional() }).safeParse(await readBody(event))
  if (!parsed.success || (!parsed.data.redirectUri && !parsed.data.code)) throw createError({ statusCode: 400, statusMessage: 'Send redirectUri to start, or code to finish.' })
  try {
    if (parsed.data.code) return { connected: true, name: await spotifyFinish(parsed.data.code) }
    return { url: spotifyAuthUrl(parsed.data.redirectUri!) }
  } catch (error) {
    if (error instanceof MusicError) throw createError({ statusCode: 409, statusMessage: error.message })
    throw error
  }
})
