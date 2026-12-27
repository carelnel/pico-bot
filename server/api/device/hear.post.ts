import { authenticateRobot, markActive, touchRobot } from '../../utils/robots'
import { askedOf, feedHearing } from '../../utils/hearing'
import { warmLocal } from '../../utils/localAi'
import { talkIsOver } from '../../utils/respond'
import { isVirtual } from '../../utils/virtual'

// The virtual robot's recording, a piece at a time (X-First on the first). The answer says whether
// the speaker has been heard to stop, so the page can stop recording too, and whether anybody spoke; what was said is then
// asked for with /api/device/converse (X-Heard: fed). A real robot sends one request instead.
export default defineEventHandler(async (event) => {
  const robot = authenticateRobot(event)
  if (!isVirtual(robot.id)) throw createError({ statusCode: 404, statusMessage: 'Robots send their recording to /api/device/converse.' })
  const piece = (await readRawBody(event, false)) ?? Buffer.alloc(0)
  const first = getHeader(event, 'x-first') !== undefined
  const asked = askedOf(getHeader(event, 'x-asked'))
  if (first) {
    // The conversation ended while it was still speaking: there is nothing to listen for.
    if (talkIsOver(robot.id, asked)) return { end: true, spoke: false }
    touchRobot(robot.id, { mode: 'listening' }, undefined, true)
    markActive(robot.id)
    warmLocal(robot.id)
  }
  return feedHearing(robot.id, piece, first, asked)
})
