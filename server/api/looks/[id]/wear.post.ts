import { z } from 'zod'
import { listLooks, wearLook } from '../../../utils/looks'

// Puts a look on one robot, or (without one) on all of them.
export default defineEventHandler(async (event) => {
  const look = listLooks().find((l) => l.id === getRouterParam(event, 'id'))
  if (!look) throw createError({ statusCode: 404, statusMessage: 'That look is not there any more.' })
  const body = z.object({ robotId: z.string().max(64).nullish() }).safeParse((await readBody(event)) ?? {})
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'Not a robot.' })
  if (body.data.robotId) getRobot(body.data.robotId)
  wearLook(look, body.data.robotId ?? null)
  return look
})
