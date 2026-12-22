import { z } from 'zod'
import { firmware09 } from '../../../utils/notify'
import { getRobot, queueCommand } from '../../../utils/robots'

const pin = z.number().int().min(-1).max(48)
const body = z.object({ presence_pin: pin, enc_clk: pin, enc_dt: pin, enc_sw: pin, enc_reverse: z.boolean().optional(), enc_steps: z.number().int().min(1).max(4).optional() })

// A presence sensor or a volume knob added to a robot that is already running: the robot keeps the
// pins in its own memory and restarts to use them. -1 means "not fitted".
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: 'The robot is offline. Try again when it is back.' })
  if (!firmware09(robot)) throw createError({ statusCode: 409, statusMessage: 'This robot needs the 0.9 update first: press "Update over Wi-Fi".' })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'A pin is a number from 0 to 48, or -1 for "not fitted".' })
  const p = parsed.data
  const used = [p.presence_pin, p.enc_clk, p.enc_dt, p.enc_sw].filter((n) => n >= 0)
  if (new Set(used).size !== used.length) throw createError({ statusCode: 400, statusMessage: 'Two of those are on the same pin.' })
  if ((p.enc_clk >= 0) !== (p.enc_dt >= 0)) throw createError({ statusCode: 400, statusMessage: 'The knob needs both CLK and DT.' })
  return queueCommand(robot.id, { type: 'parts', ...p }, 'portal')
})
