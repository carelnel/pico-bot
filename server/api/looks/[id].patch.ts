import { z } from 'zod'
import { lookName } from '../../../shared/looks'
import { listLooks, renameLook, saveLook } from '../../utils/looks'

// A new name, or (with `from`) what that robot looks like now instead of what was kept.
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const body = z.object({ name: lookName.optional(), from: z.string().max(64).optional() }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: body.error.issues[0]?.message ?? 'Not a look.' })
  if (body.data.from) {
    getRobot(body.data.from)
    return saveLook(body.data.from, body.data.name ?? listLooks().find((l) => l.id === id)?.name ?? '', id)
  }
  return renameLook(id, body.data.name ?? '')
})
