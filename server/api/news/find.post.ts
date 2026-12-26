import { z } from 'zod'
import { findFeed } from '../../utils/news'

// The news feed behind a site's address, with its newest headlines to see that it is the right one.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ address: z.string().trim().min(4).max(500).regex(/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i) }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type the address of a site, like example.com.' })
  let found: Awaited<ReturnType<typeof findFeed>>
  try {
    found = await findFeed(parsed.data.address)
  } catch (error) {
    throw createError({ statusCode: 400, statusMessage: `That site can't be read${/^answered/.test((error as Error).message) ? ` (it ${(error as Error).message})` : ' from this server'}.` })
  }
  if (!found) throw createError({ statusCode: 400, statusMessage: 'That site has no list of headlines a robot can read. Try another one, or the address of its RSS feed.' })
  return found
})
