import { z } from 'zod'
import { findCalendars } from '../../utils/caldav'

// The calendars behind a CalDAV sign-in, to pick one from. Without a password the saved one is used.
export default defineEventHandler(async (event) => {
  const body = z.object({ url: z.string().max(400), user: z.string().max(120), password: z.string().max(200).optional() }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'Send the address, the user name and the password.' })
  return findCalendars(body.data)
})
