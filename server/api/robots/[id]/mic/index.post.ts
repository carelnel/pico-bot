import { z } from 'zod'
import { expectMic, micStatus } from '../../../../utils/mic'
import { getRobot, queueCommand } from '../../../../utils/robots'

const body = z.object({ seconds: z.number().int().min(2).max(30).default(6) })

// "Listen to me": the robot sends what its microphone hears for a few seconds.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  if (robot.virtual) throw createError({ statusCode: 400, statusMessage: 'This one lives in your browser and uses your computer\'s microphone.' })
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: 'The robot is offline. Try again when it is back.' })
  if (robot.capabilities.audio === false) throw createError({ statusCode: 400, statusMessage: 'This robot was set up without a microphone and speaker.' })
  if (!robot.capabilities.micCheck) throw createError({ statusCode: 409, statusMessage: 'The robot needs its newest update for this. Update it from its page first.' })
  const parsed = body.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Between 2 and 30 seconds.' })
  const command = queueCommand(robot.id, { type: 'mic_check', seconds: parsed.data.seconds }, 'portal')
  expectMic(robot.id, command.id, parsed.data.seconds)
  return micStatus(robot.id)
})
