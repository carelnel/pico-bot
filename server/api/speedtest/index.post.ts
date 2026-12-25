import { z } from 'zod'
import { getRobot } from '../../utils/robots'
import { agreeToSpeedTests, speedState, startSpeedTest } from '../../utils/speedtest'

const body = z.object({
  /** The robot that shows the dial and says the result. Without one, only the portal shows it. */
  robotId: z.string().max(64).nullish(),
  /** Switches speed tests on (after reading what Measurement Lab does with the results) or off, without starting one. */
  agree: z.boolean().optional(),
})

const refusals = {
  setup: 'Speed tests are not switched on yet.',
  busy: 'A speed test is already running.',
  limit: 'That is enough speed tests for one day. Try again tomorrow.',
}

export default defineEventHandler(async (event) => {
  const { robotId, agree } = body.parse(await readBody(event) ?? {})
  if (agree !== undefined) {
    agreeToSpeedTests(agree)
    return speedState()
  }
  if (robotId) getRobot(robotId)
  const started = startSpeedTest(robotId ?? null)
  if (!started.ok) throw createError({ statusCode: 409, statusMessage: refusals[started.why] })
  return speedState()
})
