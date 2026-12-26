import { announceSchema, PROTOCOL_VERSION } from '../../../shared/protocol'
import { announce, authenticateRobot } from '../../utils/robots'
import { showTicker } from '../../utils/ticker'
import { viaDoor } from '../../utils/door'

// A robot says hello. Until a person pairs it in the portal it keeps saying hello every few seconds,
// showing the code it gets back on its face.
export default defineEventHandler(async (event) => {
  const hello = announceSchema.safeParse(await readBody(event))
  if (!hello.success) throw createError({ statusCode: 400, statusMessage: `That hello isn't valid: ${hello.error.issues[0]?.message}` })
  if (viaDoor(event)) {
    // Through the robots' door (which may be open to the internet) a hello only ever confirms a
    // robot that is already paired. Pairing, and taking a paired robot's place, happen at home.
    const robot = authenticateRobot(event)
    if (hello.data.id !== robot.id) throw createError({ statusCode: 403, statusMessage: 'Pairing happens at home, on the portal\'s own address.' })
  }
  const result = announce(hello.data, getRequestIP(event, { xForwardedFor: true }))
  // It just started, or found its way back: a timer that runs goes on its face again.
  if (result.status === 'paired') showTicker(hello.data.id)
  return { ...result, protocol: PROTOCOL_VERSION }
})
