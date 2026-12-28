import { z } from 'zod'
import { partKeys } from '../../../../shared/connected'
import { foundParts, setSeen } from '../../../utils/connected'
import { getRobot } from '../../../utils/robots'

const body = z.object({ part: z.enum(partKeys), works: z.boolean() })

// What a person saw or heard of a part that can't answer for itself.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id') ?? '')
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say which part, and whether it works.' })
  if (!foundParts(robot.id)) throw createError({ statusCode: 409, statusMessage: 'Let the robot check its parts first.' })
  return { found: setSeen(robot.id, parsed.data.part, parsed.data.works) }
})
