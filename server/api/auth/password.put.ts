import { z } from 'zod'
import { passwordRight, passwordSet, setPassword, signedIn, signIn } from '../../utils/auth'

// Set, change or remove the portal's password. Changing it needs the one in use now.
export default defineEventHandler(async (event) => {
  const body = z.object({ current: z.string().max(200).default(''), next: z.string().max(200) }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'Type a password.' })
  if (passwordSet() && (!signedIn(event) || !passwordRight(body.data.current))) throw createError({ statusCode: 403, statusMessage: 'The current password is not right.' })
  if (body.data.next && body.data.next.length < 6) throw createError({ statusCode: 400, statusMessage: 'Make it at least six characters.' })
  setPassword(body.data.next)
  if (body.data.next) signIn(event)
  return { passwordSet: Boolean(body.data.next) }
})
