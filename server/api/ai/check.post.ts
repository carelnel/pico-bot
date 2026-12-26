import { z } from 'zod'
import { checkLocal } from '../../utils/ai'
import { localKeyFor } from '../../utils/aiModels'

const body = z.object({ url: z.string().trim().min(1).max(300), model: z.string().trim().min(1).max(200), key: z.string().max(500).optional(), robot: z.string().max(64).optional() })

// Tries your own AI with a real question, as it stands on the page: nothing has to be saved first.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Fill in its address and pick a model first.' })
  const { url, model, key, robot } = parsed.data
  return checkLocal(robot ?? null, { localUrl: url, localModel: model, localKey: key || localKeyFor(url) })
})
