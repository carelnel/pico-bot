import { micStatus } from '../../../../utils/mic'
import { getRobot, queueCommand } from '../../../../utils/robots'

// The robot plays the recording on its own speaker.
export default defineEventHandler((event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: 'The robot is offline. Try again when it is back.' })
  if (!micStatus(robot.id)?.clip) throw createError({ statusCode: 404, statusMessage: 'There is no recording any more. Make a new one.' })
  return queueCommand(robot.id, { type: 'music', path: '/api/device/music/clip', title: 'what it heard' }, 'portal')
})
