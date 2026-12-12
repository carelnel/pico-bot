import { z } from 'zod'
import { anthropicModels, askAi } from '../../utils/ai'

const body = z.object({ message: z.string().min(1).max(2000) })

// Talk to the robot's brain from the browser, without a robot.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type a message first.' })
  const started = Date.now()
  const reply = await askAi(null, parsed.data.message)
  return { ...reply, ms: Date.now() - started, models: anthropicModels }
})
