import { authenticateRobot } from '../../../utils/robots'
import { isVirtual } from '../../../utils/virtual'
import { feedWake } from '../../../utils/wake'

// The virtual robot's wake word listening. A real robot keeps a connection open on port 8097 and
// pours its microphone into it; a web page can't do that, so it sends the same frames a little at a
// time and gets the news back ("it heard the wake word", "here is the reply") with each answer.
export default defineEventHandler(async (event) => {
  const robot = authenticateRobot(event)
  if (!isVirtual(robot.id)) throw createError({ statusCode: 404, statusMessage: 'Robots stream their microphone to the wake word port instead.' })
  const frames = (await readRawBody(event, false)) ?? Buffer.alloc(0)
  return feedWake(robot.id, frames)
})
