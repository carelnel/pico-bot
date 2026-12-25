import { z } from 'zod'
import { previewReply } from '../../utils/respond'

const body = z.object({ text: z.string().trim().min(1).max(300), personality: z.string().max(40).optional(), robot: z.string().max(64).optional() })

// The cheat sheet's "try a phrase" box: which command a sentence is, and what the robot would say.
// Nothing happens for real (no timer starts, the volume stays put).
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type something to try.' })
  return previewReply(parsed.data.text, parsed.data.personality, parsed.data.robot)
})
