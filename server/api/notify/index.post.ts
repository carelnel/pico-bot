import { z } from 'zod'
import { chestKeys } from '../../../shared/chest'
import { expressionKeys, gestureKeys } from '../../../shared/face'
import { alertKindKeys } from '../../../shared/settings'
import { alert } from '../../utils/notify'
import { listRobots } from '../../utils/robots'
import { getSettings } from '../../utils/settings'

const body = z.object({
  /** What it should say. */
  text: z.string().trim().min(1).max(300),
  /** A few words for its chest when it is only shown. */
  title: z.string().trim().max(40).optional(),
  /** Decides how loud it arrives: follows Sound & alerts like everything else. */
  kind: z.enum(alertKindKeys).optional(),
  /** A robot's name or id. Left out: every robot. */
  robot: z.string().trim().max(60).optional(),
  expression: z.enum(expressionKeys).optional(),
  chest: z.string().max(40).optional(),
  gesture: z.enum(gestureKeys).optional(),
})

// For other systems on your network (Home Assistant, a script, a doorbell): make the robot say
// or show something. It goes through the same rules as its own alerts: mute, soft, do not disturb.
export default defineEventHandler(async (event) => {
  const sent: unknown = await readBody(event).catch(() => null)
  // Simple senders can put it all in the address: /api/notify?text=Hello
  const parsed = body.safeParse(Object.assign({}, getQuery(event), sent && typeof sent === 'object' ? sent : {}))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Send at least "text": what the robot should say (300 characters at most).' })
  const d = parsed.data
  let robotId: string | null = null
  if (d.robot) {
    const wanted = d.robot.toLowerCase()
    const robot = listRobots('paired').find((r) => r.id.toLowerCase() === wanted || r.name.toLowerCase() === wanted)
    if (!robot) throw createError({ statusCode: 404, statusMessage: `There is no robot called "${d.robot}".` })
    robotId = robot.id
  }
  const custom = getSettings().chest.custom.map((c) => c.key)
  const chest = d.chest && (chestKeys.includes(d.chest) || custom.includes(d.chest)) ? d.chest : 'notification'
  const delivered = await alert({ kind: d.kind ?? 'message', text: d.text, scroll: d.title || d.text.slice(0, 40), expression: d.expression ?? 'surprised', chest, gesture: d.gesture, robotId })
  return { ok: true, delivered }
})
