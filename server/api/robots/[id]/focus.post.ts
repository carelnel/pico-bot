import { z } from 'zod'
import { focusFor, pauseFocus, resumeFocus, skipBreak, startFocus, stopFocus } from '../../../utils/day'
import { getRobot } from '../../../utils/robots'
import { getSettings } from '../../../utils/settings'

// Starts, pauses or ends a focus session on this robot: do not disturb, with a countdown on its chest.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const parsed = z.object({ action: z.enum(['start', 'stop', 'pause', 'resume', 'skip']), minutes: z.number().min(1).max(240).optional(), rounds: z.union([z.number().int().min(1).max(8), z.literal('set')]).optional() }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Start, stop, pause, resume or skip?' })
  const { action, minutes, rounds } = parsed.data
  if (action === 'start') await startFocus(robot.id, minutes ? minutes * 60 : undefined, rounds === 'set' ? getSettings().day.focusRounds : rounds ?? 1)
  else if (action === 'pause') await pauseFocus(robot.id)
  else if (action === 'resume') await resumeFocus(robot.id)
  else if (action === 'skip') await skipBreak(robot.id)
  else await stopFocus(robot.id)
  return { focus: focusFor(robot.id) }
})
