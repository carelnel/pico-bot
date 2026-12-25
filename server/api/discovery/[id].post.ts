import { z } from 'zod'
import { robotSections } from '../../../shared/robotSettings'
import { getRobot, pair } from '../../utils/robots'
import { copySettings } from '../../utils/settings'

const body = z.object({ code: z.string().regex(/^\d{4}$/, 'The code is 4 digits'), name: z.string().max(40).optional(), copyFrom: z.string().max(64).optional() })

export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Not valid' })
  const { code, name, copyFrom } = parsed.data
  // "Start with Pico's settings": looked up first, so a robot that is gone doesn't leave it half done.
  const example = copyFrom ? getRobot(copyFrom) : null
  const robot = pair(getRouterParam(event, 'id')!, code, name)
  if (example && example.id !== robot.id) copySettings(example.id, robot.id, robotSections)
  return robot
})
