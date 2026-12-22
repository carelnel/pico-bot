import { startUpdate } from '../../../utils/updates'
import { getRobot } from '../../../utils/robots'

// "Update over Wi-Fi": the robot fetches the program files from this server and restarts with them.
export default defineEventHandler((event) => {
  const robot = getRobot(getRouterParam(event, 'id') ?? '')
  if (!robot) throw createError({ statusCode: 404, statusMessage: 'There is no such robot.' })
  return startUpdate(robot)
})
