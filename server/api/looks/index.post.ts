import { z } from 'zod'
import { lookName } from '../../../shared/looks'
import { saveLook } from '../../utils/looks'

// Keeps what a robot looks like now under a name.
export default defineEventHandler(async (event) => {
  const body = z.object({ name: lookName, robotId: z.string().max(64).nullish() }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: body.error.issues[0]?.message ?? 'Not a look.' })
  if (body.data.robotId) getRobot(body.data.robotId)
  return saveLook(body.data.robotId ?? null, body.data.name)
})
