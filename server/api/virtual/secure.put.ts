import { z } from 'zod'
import { setSecurePortal } from '../../utils/secure'

// Switches the portal's secure address (https, port 8099) on or off. See server/utils/secure.ts.
export default defineEventHandler(async (event) => {
  const body = z.object({ on: z.boolean() }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'Say whether it should be on.' })
  return setSecurePortal(body.data.on)
})
