import { stopBanter } from '../../../utils/banter'
import { acknowledge } from '../../../utils/notify'
import { getRobot, queueCommand } from '../../../utils/robots'

// Stop: whatever is ringing or playing on this robot ends.
export default defineEventHandler((event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const wasRinging = acknowledge(robot.id)
  stopBanter(robot.id)
  queueCommand(robot.id, { type: 'chest', name: 'off', seconds: 1 }, 'portal')
  return { wasRinging }
})
