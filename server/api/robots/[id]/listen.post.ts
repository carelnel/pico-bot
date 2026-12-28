import { hearPhone, talkName } from '../../../utils/phoneTalk'
import { getRobot } from '../../../utils/robots'

// The next piece of what somebody says into their phone, for this robot (raw 16-bit mono samples at
// 16 kHz). X-Talk names the recording, X-First begins it. Answers whether the speaker has stopped.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const talk = talkName(getHeader(event, 'x-talk'))
  const piece = (await readRawBody(event, false)) ?? Buffer.alloc(0)
  return hearPhone(robot, talk, piece, getHeader(event, 'x-first') !== undefined)
})
