import { buttonSettings } from '../../../../shared/buttons'
import { tryButton } from '../../../utils/buttons'
import { getRobot } from '../../../utils/robots'

// "Try it" on the Buttons page: does what a press would do, saved or not.
const slot = buttonSettings.shape.left.shape.tap

export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: 'The robot is offline. Try again when it is back.' })
  const parsed = slot.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'That is not something a button can do.' })
  await tryButton(robot, parsed.data)
  return { ok: true }
})
