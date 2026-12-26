import { z } from 'zod'
import { briefingText } from '../../../utils/day'
import { alert } from '../../../utils/notify'
import { tryQuirk } from '../../../utils/quirks'
import { getRobot } from '../../../utils/robots'

// "Show me" buttons: a fidget, a greeting, the morning briefing or one of its unprompted lines, now.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const parsed = z.object({ what: z.string().max(30) }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Try what?' })
  if (parsed.data.what === 'briefing') {
    const text = await briefingText(robot.id)
    await alert({ kind: 'briefing', text, scroll: 'Good morning', expression: 'happy', chest: 'calendar', gesture: 'wave', robotId: robot.id, phone: false })
    return { text }
  }
  await tryQuirk(robot, parsed.data.what)
  return { ok: true }
})
