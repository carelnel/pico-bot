import { z } from 'zod'
import { MAX_STOP_SECONDS, noiseKeys } from '../../../shared/sounds'
import { MusicError, playMusic, playNoise, skipMusic, stopMusic, stopMusicIn } from '../../utils/music'
import { listRobots } from '../../utils/robots'

const body = z.object({
  action: z.enum(['play', 'stop', 'next', 'previous', 'noise', 'timer']),
  query: z.string().max(120).optional(),
  noise: z.enum(noiseKeys).optional(),
  /** Stop by itself after this long. For "timer", nothing means: play on. */
  seconds: z.number().int().min(5).max(MAX_STOP_SECONDS).nullish(),
  robotId: z.string().optional(),
})

// The Music page's buttons: play something, rain or the sea, stop (now or in a while), next.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say what to do: play, stop, next or previous.' })
  const { action, query, noise, seconds } = parsed.data
  const robotId = parsed.data.robotId ?? listRobots('paired').find((r) => r.online)?.id ?? listRobots('paired')[0]?.id
  if (!robotId) throw createError({ statusCode: 409, statusMessage: 'Pair a robot first.' })
  try {
    if (action === 'stop') return { stopped: await stopMusic(robotId) }
    if (action === 'noise') return { playing: playNoise(robotId, noise ?? 'rain', seconds ?? undefined) }
    if (action === 'timer') {
      stopMusicIn(robotId, seconds ?? null)
      return { stopsIn: seconds ?? null }
    }
    if (action === 'play') {
      const playing = await playMusic(robotId, query ?? '')
      if (seconds) stopMusicIn(robotId, seconds)
      return { playing }
    }
    return { playing: await skipMusic(robotId, action === 'previous') }
  } catch (error) {
    if (error instanceof MusicError) throw createError({ statusCode: 409, statusMessage: error.message })
    throw error
  }
})
