import { answerPhone, talkName } from '../../../utils/phoneTalk'
import { getRobot } from '../../../utils/robots'

// The recording from somebody's phone is over: the robot answers it out loud, and the page is told
// what was heard and what it says. With `cancel` it was not meant after all.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const body = await readBody<{ talk?: unknown; cancel?: unknown } | null>(event)
  return answerPhone(event, robot, talkName(body?.talk), body?.cancel === true)
})
