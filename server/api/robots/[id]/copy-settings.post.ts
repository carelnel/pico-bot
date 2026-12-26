import { z } from 'zod'
import { robotSections } from '../../../../shared/robotSettings'
import type { RobotSection } from '../../../../shared/robotSettings'
import { remember } from '../../../utils/changes'
import { getRobot } from '../../../utils/robots'
import { copySettings, publicSettings } from '../../../utils/settings'

const body = z.object({ to: z.array(z.string().max(64)).min(1).max(50), sections: z.array(z.enum(robotSections as [RobotSection, ...RobotSection[]])).min(1), keys: z.array(z.string().max(40)).max(40).optional() })

// "Copy to another robot": the parts of the settings named here, from this robot to others.
export default defineEventHandler(async (event) => {
  const from = getRobot(getRouterParam(event, 'id')!)
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Which settings, and to which robots?' })
  const to = [...new Set(parsed.data.to)].filter((id) => id !== from.id).map((id) => getRobot(id))
  if (!to.length || to.some((r) => r.status !== 'paired')) throw createError({ statusCode: 400, statusMessage: 'Pick a paired robot to copy to.' })
  const { sections, keys } = parsed.data
  remember(() => to.forEach((robot) => copySettings(from.id, robot.id, sections, keys)), { what: `Copied from ${from.name}` })
  return publicSettings()
})
