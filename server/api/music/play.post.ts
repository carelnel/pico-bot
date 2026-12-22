import { z } from 'zod'
import { MusicError, playMusic, skipMusic, stopMusic } from '../../utils/music'
import { listRobots } from '../../utils/robots'

// The Music page's buttons: play something, stop, next.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ action: z.enum(['play', 'stop', 'next', 'previous']), query: z.string().max(120).optional(), robotId: z.string().optional() }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say what to do: play, stop, next or previous.' })
  const robotId = parsed.data.robotId ?? listRobots('paired').find((r) => r.online)?.id ?? listRobots('paired')[0]?.id
  if (!robotId) throw createError({ statusCode: 409, statusMessage: 'Pair a robot first.' })
  try {
    if (parsed.data.action === 'stop') return { stopped: await stopMusic(robotId) }
    if (parsed.data.action === 'play') return { playing: await playMusic(robotId, parsed.data.query ?? '') }
    return { playing: await skipMusic(robotId, parsed.data.action === 'previous') }
  } catch (error) {
    if (error instanceof MusicError) throw createError({ statusCode: 409, statusMessage: error.message })
    throw error
  }
})
