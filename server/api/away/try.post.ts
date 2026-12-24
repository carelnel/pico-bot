import { z } from 'zod'
import { getRobot, queueCommand } from '../../utils/robots'
import { getSettings } from '../../utils/settings'
import { compareVersions } from '../../utils/updates'

// "Try it now": the robot uses the away address for a few minutes although it is at home, which
// tests the whole way round (out to the internet and back in through the tunnel) without leaving the house.
export default defineEventHandler(async (event) => {
  const body = z.object({ robotId: z.string().max(64), to: z.enum(['away', 'home']) }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'Which robot?' })
  const robot = getRobot(body.data.robotId)
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: `${robot.name} is not switched on.` })
  if (!/^\d/.test(robot.firmware ?? '') || compareVersions(robot.firmware!, '0.12.0') < 0) throw createError({ statusCode: 409, statusMessage: `${robot.name} needs firmware 0.12 for this. Update it on its page first.` })
  const { away } = getSettings()
  if (body.data.to === 'away' && !(away.enabled && away.url)) throw createError({ statusCode: 409, statusMessage: 'Save an away address and switch it on first.' })
  queueCommand(robot.id, { type: 'route', to: body.data.to, minutes: 5 })
  return { ok: true }
})
