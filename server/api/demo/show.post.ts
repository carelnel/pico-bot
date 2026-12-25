import { z } from 'zod'
import { showActKeys } from '../../../shared/demo'
import { playShow, stopDemoShow } from '../../utils/demo'
import { getRobot } from '../../utils/robots'

// Plays the show on a robot (all of it, or one act), or stops it.
export default defineEventHandler(async (event) => {
  const body = z.object({ robotId: z.string().max(64), act: z.enum(showActKeys).optional(), stop: z.boolean().optional() }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'Which robot, and which act?' })
  const robot = getRobot(body.data.robotId)
  if (robot.status !== 'paired') throw createError({ statusCode: 409, statusMessage: `${robot.name} is not paired yet.` })
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: `${robot.name} is out of reach right now. It can still start the show by itself: hold its head, or press its button.` })
  const command = body.data.stop ? stopDemoShow(robot.id) : playShow(robot.id, body.data.act)
  return { ok: true, id: command.id }
})
