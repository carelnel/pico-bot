import { z } from 'zod'
import { buttonKeys, buttonPinTrouble } from '../../../../shared/buttons'
import { boards, pinTrouble, pinsTaken } from '../../../../shared/boards'
import { firmware015, firmware09 } from '../../../utils/notify'
import { getRobot, queueCommand } from '../../../utils/robots'

const pin = z.number().int().min(-1).max(48)
const body = z.object({ presence_pin: pin, enc_clk: pin, enc_dt: pin, enc_sw: pin, enc_reverse: z.boolean().optional(), enc_steps: z.number().int().min(1).max(4).optional(),
  btn_left: pin.optional(), btn_center: pin.optional(), btn_right: pin.optional(), btn_high: z.array(z.enum(buttonKeys)).optional() })

// A presence sensor, a volume knob or touch buttons added to a robot that is already running: the robot keeps the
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
  const buttons = buttonKeys.map((k) => ({ key: k, pin: p[`btn_${k}`] ?? -1 })).filter((b) => b.pin >= 0)
  if (buttons.length) {
    if (!firmware015(robot)) throw createError({ statusCode: 409, statusMessage: 'The touch buttons need the 0.15 update first: press "Update over Wi-Fi".' })
    const pins = [...used, ...buttons.map((b) => b.pin)]
    if (new Set(pins).size !== pins.length) throw createError({ statusCode: 400, statusMessage: 'Two of those are on the same pin.' })
    const board = boards.find((b) => b.key === robot.board)
    const trouble = board && buttonPinTrouble(board.family, Object.fromEntries(buttons.map((b) => [b.key, b.pin])), p.btn_high ?? [])
    if (trouble) throw createError({ statusCode: 400, statusMessage: trouble })
  }
  const its = boards.find((b) => b.key === robot.board)
  if (its) {
    // (Only what the robot says itself counts: the usual pins of its board may not be how this one is wired.)
    const told = pinsTaken(robot.board, robot.capabilities)
    const taken = told.sure ? told.taken : {}
    for (const n of used) {
      const why = pinTrouble(its, n, taken)
      if (why) throw createError({ statusCode: 400, statusMessage: why })
    }
    for (const b of buttons) {
      const why = pinTrouble(its, b.pin, taken, true)
      if (why) throw createError({ statusCode: 400, statusMessage: why })
    }
  }
  if ((p.enc_clk >= 0) !== (p.enc_dt >= 0)) throw createError({ statusCode: 400, statusMessage: 'The knob needs both CLK and DT.' })
  return queueCommand(robot.id, { type: 'parts', ...p }, 'portal')
})
