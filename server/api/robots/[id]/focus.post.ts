import { z } from 'zod'
import { focusFor, startFocus, stopFocus } from '../../../utils/day'
import { getRobot } from '../../../utils/robots'

// Starts or ends a focus session on this robot: do not disturb, with a countdown on its chest.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const parsed = z.object({ action: z.enum(['start', 'stop']), minutes: z.number().min(1).max(240).optional() }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Start or stop?' })
  if (parsed.data.action === 'start') await startFocus(robot.id, parsed.data.minutes ? parsed.data.minutes * 60 : undefined)
  else await stopFocus(robot.id)
  return { focus: focusFor(robot.id) }
})
