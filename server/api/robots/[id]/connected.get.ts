import { foundParts } from '../../../utils/connected'
import { commandHistory, getRobot } from '../../../utils/robots'

// Which parts the robot found on its wires when it last looked (asked for with the command
// `find_parts`), and how the last look went or is going.
export default defineEventHandler((event) => {
  const robot = getRobot(getRouterParam(event, 'id') ?? '')
  const look = commandHistory(robot.id, 1, undefined, false, 'find_parts').find((c) => c.type === 'find_parts') ?? null
  return { found: foundParts(robot.id), look }
})
