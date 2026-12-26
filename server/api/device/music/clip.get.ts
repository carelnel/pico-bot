import { authenticateRobot } from '../../../utils/robots'
import { micForSpeaker } from '../../../utils/mic'

// The robot plays back what it just heard (the Mic & speaker page asked it to).
export default defineEventHandler((event) => {
  const robot = authenticateRobot(event)
  const clip = micForSpeaker(robot.id)
  if (!clip) throw createError({ statusCode: 404, statusMessage: 'There is no recording any more.' })
  setHeader(event, 'content-type', 'application/octet-stream')
  return clip
})
