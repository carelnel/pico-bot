import { pictureBytes } from '../../utils/pictures'
import { authenticateRobot } from '../../utils/robots'

// A picture for the robot's screen, exactly as the screen takes it.
export default defineEventHandler((event) => {
  authenticateRobot(event)
  const bytes = pictureBytes(String(getQuery(event).id ?? ''))
  if (!bytes) throw createError({ statusCode: 404, statusMessage: 'That picture is not there any more.' })
  setHeader(event, 'content-type', 'application/octet-stream')
  setHeader(event, 'content-length', bytes.length)
  return bytes
})
