import { FIRMWARE_VERSION, programFiles } from '../../../utils/firmware'
import { getRobot, queueCommand } from '../../../utils/robots'

// "Update over Wi-Fi": the robot fetches the program files from this server and restarts with them.
export default defineEventHandler((event) => {
  const robot = getRobot(getRouterParam(event, 'id') ?? '')
  if (!robot) throw createError({ statusCode: 404, statusMessage: 'There is no such robot.' })
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: 'The robot is not switched on, so it can\'t fetch the update.' })
  const [major = 0, minor = 0] = (robot.firmware ?? '0').split('.').map(Number)
  if (robot.firmware !== 'sim' && !(major > 0 || minor >= 8)) throw createError({ statusCode: 409, statusMessage: 'This robot\'s firmware is too old to update itself. Copy the files over once with Thonny; after that it can.' })
  return queueCommand(robot.id, { type: 'update', files: programFiles, version: FIRMWARE_VERSION })
})
