import { z } from 'zod'
import { startDemo, stopDemo } from '../../utils/demo'
import { publicSettings } from '../../utils/settings'

// The demo switch: on (for a number of hours, or until switched off) or off.
export default defineEventHandler(async (event) => {
  const body = z.object({ on: z.boolean(), hours: z.number().min(0.25).max(24).optional() }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'On or off?' })
  if (body.data.on) startDemo(body.data.hours)
  else stopDemo()
  return publicSettings()
})
