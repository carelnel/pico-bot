import { z } from 'zod'
import { getRobot, queueCommand } from '../../../utils/robots'
import { compareVersions } from '../../../utils/updates'

const body = z.object({ action: z.enum(['list', 'read', 'remove']), name: z.string().regex(/^[\w.-]{1,40}$/).optional() })

// Asks the robot for its file list, for one file, or to delete one of its error logs.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id') ?? '')
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: 'The robot is offline, so its files can\'t be read right now.' })
  if (/^\d/.test(robot.firmware ?? '') && compareVersions(robot.firmware!, '0.10.0') < 0) throw createError({ statusCode: 409, statusMessage: 'Reading its files needs firmware 0.10 on the robot. Update it first.' })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'That is not something to ask for.' })
  const { action, name } = parsed.data
  if (action === 'list') return queueCommand(robot.id, { type: 'files' }, 'portal')
  if (!name) throw createError({ statusCode: 400, statusMessage: 'Which file?' })
  if (action === 'read') return queueCommand(robot.id, { type: 'read', name }, 'portal')
  if (!/^error(\.old)?\.log$/.test(name)) throw createError({ statusCode: 400, statusMessage: 'Only its error logs can be deleted from here.' })
  return queueCommand(robot.id, { type: 'remove', name }, 'portal')
})
