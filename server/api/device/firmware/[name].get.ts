import { programFile } from '../../../utils/firmware'
import { authenticateRobot } from '../../../utils/robots'

// One program file, for a robot that updates itself over Wi-Fi. config.py (its pins and Wi-Fi
// password) is never served here: that one stays as it is on the robot.
export default defineEventHandler(async (event) => {
  authenticateRobot(event)
  const content = await programFile(getRouterParam(event, 'name') ?? '')
  if (content === null) throw createError({ statusCode: 404, statusMessage: 'There is no such firmware file.' })
  const bytes = new TextEncoder().encode(content)
  setHeader(event, 'content-type', 'text/x-python; charset=utf-8')
  setHeader(event, 'content-length', bytes.length)
  return bytes
})
