import { z } from 'zod'
import { markWake } from '../../../utils/wakeLog'

const body = z.object({ mark: z.enum(['false', 'real']).nullable() })

// "That wasn't me" (or "it was", or neither) about one wake-up.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  const id = Number(getRouterParam(event, 'id'))
  if (!parsed.success || !Number.isInteger(id)) throw createError({ statusCode: 400, statusMessage: 'Say whether that wake-up was "real" or "false".' })
  const entry = markWake(id, parsed.data.mark)
  if (!entry) throw createError({ statusCode: 404, statusMessage: 'That wake-up is no longer on the list.' })
  return entry
})
