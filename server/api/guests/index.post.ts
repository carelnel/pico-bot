import { z } from 'zod'
import { guestSpans } from '../../../shared/guests'
import { passwordSet } from '../../utils/auth'
import { addGuest } from '../../utils/guests'

const body = z.object({
  name: z.string().trim().min(1, 'Who is it for?').max(40),
  robots: z.array(z.string().max(64)).max(50).default([]),
  day: z.boolean().default(false),
  own: z.boolean().default(false),
  days: z.number().refine((n) => guestSpans.some((s) => s.days === n)),
})

export default defineEventHandler(async (event) => {
  // Without a password everybody is let in everywhere, and a link that seems to say otherwise would be a lie.
  if (!passwordSet()) throw createError({ statusCode: 409, statusMessage: 'Set a portal password first. Without one, anybody on your network can already open everything.' })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Not valid' })
  return addGuest(parsed.data)
})
