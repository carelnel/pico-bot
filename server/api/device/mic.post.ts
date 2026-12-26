import { hearMic } from '../../utils/mic'
import { authenticateRobot, touchRobot } from '../../utils/robots'

// What a robot's microphone hears, sent while it hears it, when the Mic & speaker page asked for it.
export default defineEventHandler(async (event) => {
  const robot = authenticateRobot(event)
  touchRobot(robot.id, { mode: 'listening' }, undefined, true)
  await hearMic(robot.id, event.node.req, Number(getHeader(event, 'x-mic-shift')))
  touchRobot(robot.id, {}, undefined, true)
  return { ok: true }
})
