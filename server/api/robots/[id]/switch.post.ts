import { z } from 'zod'
import { getRobot, queueCommand } from '../../../utils/robots'

const body = z.object({
  audio: z.boolean().optional(),
  servos: z.boolean().optional(),
  matrix: z.enum(['max7219', 'ws2812', 'none']).optional(),
  touch: z.enum(['pad', 'cst816s', 'none']).optional(),
}).refine((b) => Object.keys(b).length > 0)

// A microphone and speaker, arms, chest lights or touch that were left out (or put in) when the
// robot's program was made: switched on or off over Wi-Fi. The robot keeps it in its own memory and
// restarts; it says no itself when something else is on one of the pins (firmware/inputs.py).
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id') ?? '')
  if (robot.status !== 'paired' || robot.virtual) throw createError({ statusCode: 400, statusMessage: 'That only works for a paired robot of your own.' })
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: 'The robot is offline. Try again when it is back.' })
  if (!robot.capabilities.findParts) throw createError({ statusCode: 409, statusMessage: 'The robot needs its newest update for this. Update it from its page first.' })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say which part to switch on or off.' })
  return queueCommand(robot.id, { type: 'parts', ...parsed.data }, 'portal')
})
