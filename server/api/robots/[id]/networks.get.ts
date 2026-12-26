import { commandHistory, getRobot } from '../../../utils/robots'
import { robotNetworks } from '../../../utils/diagnostics'

// The Wi-Fi networks the robot last heard around it (a look around is asked for with the command
// `wifi_scan`), and how the last change to another network went or is going.
export default defineEventHandler((event) => {
  const robot = getRobot(getRouterParam(event, 'id') ?? '')
  const join = commandHistory(robot.id, 1, undefined, false, 'wifi_join').find((c) => c.type === 'wifi_join') ?? null
  return { list: robotNetworks(robot.id), join }
})
