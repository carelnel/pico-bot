import { tooManyTries, wrongTry } from '../../utils/auth'
import { guestIn } from '../../utils/guests'

// Opening a guest link: its secret is swapped for a cookie. Without a password there is nothing to open.
export default defineEventHandler(async (event) => {
  const who = `guest ${getRequestIP(event) ?? 'someone'}`
  if (tooManyTries(who)) throw createError({ statusCode: 429, statusMessage: 'Too many tries. Wait ten minutes and open the link again.' })
  const token = (await readBody(event))?.token
  if (typeof token !== 'string' || token.length > 100 || !guestIn(event, token)) {
    wrongTry(who)
    throw createError({ statusCode: 403, statusMessage: 'This link has run out or was taken back. Ask for a new one.' })
  }
  return { ok: true }
})
