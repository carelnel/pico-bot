import { z } from 'zod'
import { anthropicModels } from '../../utils/ai'
import { respond } from '../../utils/respond'

const body = z.object({ message: z.string().min(1).max(2000) })

// Talk to the robot from the browser, without a robot: built-in commands and the AI, in character.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type a message first.' })
  const started = Date.now()
  const reply = await respond(null, parsed.data.message)
  return { ...reply, ms: Date.now() - started, models: anthropicModels }
})
