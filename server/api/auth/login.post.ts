import { z } from 'zod'
import { passwordRight, rightTry, signIn, tooManyTries, wrongTry } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  const who = getRequestIP(event) ?? 'someone'
  if (tooManyTries(who)) throw createError({ statusCode: 429, statusMessage: 'Too many wrong guesses. Try again in ten minutes.' })
  const body = z.object({ password: z.string().max(200) }).safeParse(await readBody(event))
  if (!body.success || !passwordRight(body.data.password)) {
    wrongTry(who)
    throw createError({ statusCode: 403, statusMessage: 'That is not the password.' })
  }
  rightTry(who)
  signIn(event)
  return { ok: true }
})
