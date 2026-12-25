import { z } from 'zod'
import { tidyDemo } from '../../utils/demo'
import { getRobot } from '../../utils/robots'

// After a demo: forget what the room said to a robot, and cancel what it was asked to set.
export default defineEventHandler(async (event) => {
  const body = z.object({ robotId: z.string().max(64) }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'Which robot?' })
  return tidyDemo(getRobot(body.data.robotId).id)
})
