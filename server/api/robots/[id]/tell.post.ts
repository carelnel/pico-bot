import { z } from 'zod'
import { asGuest, guestOf } from '../../../utils/guests'
import { listenAgain, tellRobot } from '../../../utils/respond'
import { getRobot } from '../../../utils/robots'

// Type to a robot as if you said it out loud: "set a pasta timer for ten minutes", "what's on today".
// Handy while its microphone is still in the post, or when it is too noisy to talk.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const parsed = z.object({ text: z.string().trim().min(1).max(500) }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type something to say to it.' })
  const guest = guestOf(event)
  if (guest) {
    const { say, expression, chest, gesture, ms, silent } = await asGuest(guest, () => tellRobot(robot.id, parsed.data.text))
    return { say, expression, chest, gesture, ms, silent }
  }
  const reply = await tellRobot(robot.id, parsed.data.text)
  // "Let's talk", typed: from here on it is spoken.
  if (reply.command === 'talk_start' && robot.capabilities.audio) listenAgain(robot.id, reply, parsed.data.text)
  return reply
})
