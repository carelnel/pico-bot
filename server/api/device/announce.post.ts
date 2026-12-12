import { announceSchema, PROTOCOL_VERSION } from '../../../shared/protocol'
import { announce } from '../../utils/robots'

// A robot says hello. Until a person pairs it in the portal it keeps saying hello every few seconds,
// showing the code it gets back on its face.
export default defineEventHandler(async (event) => {
  const hello = announceSchema.safeParse(await readBody(event))
  if (!hello.success) throw createError({ statusCode: 400, statusMessage: `That hello isn't valid: ${hello.error.issues[0]?.message}` })
  const result = announce(hello.data, getRequestIP(event, { xForwardedFor: true }))
  return { ...result, protocol: PROTOCOL_VERSION }
})
