import { z } from 'zod'
import { robotOverrides } from '../../../../shared/settings'
import { updateRobot } from '../../../utils/robots'

const patch = z.object({ name: z.string().min(1).max(40).optional(), overrides: robotOverrides.optional() })

export default defineEventHandler(async (event) => {
  const body = patch.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: body.error.issues[0]?.message ?? 'Not valid' })
  return updateRobot(getRouterParam(event, 'id')!, body.data)
})
