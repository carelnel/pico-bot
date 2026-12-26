import { z } from 'zod'
import { getRobot } from '../../utils/robots'
import { SpeakerError, speakerOff, speakerOn, speakerStatus } from '../../utils/soloist'

const body = z.object({
  action: z.enum(['on', 'off', 'forget']),
  robotId: z.string().max(64).optional(),
  /** The personal key from Spotify's page. Passed on to Spotify's player and not kept or shown anywhere. */
  key: z.string().trim().max(4096).optional(),
})

// Spotify on the robot's own speaker: on (with a key the first time), off, or off with everything thrown away.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say what to do: on, off or forget.' })
  const { action, robotId, key } = parsed.data
  if (action === 'on') {
    if (!robotId || getRobot(robotId).status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Choose a robot first.' })
    try {
      await speakerOn(robotId, key)
    } catch (error) {
      if (error instanceof SpeakerError) throw createError({ statusCode: 409, statusMessage: error.message })
      throw error
    }
  } else await speakerOff(action === 'forget')
  return speakerStatus()
})
