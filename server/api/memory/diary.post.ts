import { z } from 'zod'
import { AiDown } from '../../utils/aiCall'
import { downMessage, writeDiary } from '../../utils/ai'

// Writes the diary line for a robot's latest conversation now, instead of waiting for it to go quiet.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ robotId: z.string().min(1).max(80) }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Which robot?' })
  getRobot(parsed.data.robotId)
  try {
    return { text: await writeDiary(parsed.data.robotId, true) }
  } catch (error) {
    throw createError({ statusCode: 502, statusMessage: error instanceof AiDown ? downMessage(error) : 'The diary couldn\'t be written just now.' })
  }
})
