import { sendStream } from 'h3'
import type { NoiseKey } from '../../../../shared/sounds'
import { noiseKeys } from '../../../../shared/sounds'
import { FADE_SECONDS, musicStopsIn, nowPlaying } from '../../../utils/music'
import { noiseStream } from '../../../utils/noise'
import { authenticateRobot } from '../../../utils/robots'

// Rain, the sea, a fan or white noise, for as long as the robot listens or until its stop timer runs out.
export default defineEventHandler((event) => {
  const robot = authenticateRobot(event)
  const kind = String(getQuery(event).kind) as NoiseKey
  if (!noiseKeys.includes(kind)) throw createError({ statusCode: 404, statusMessage: 'There is no such sound.' })
  const stream = noiseStream(kind, () => (nowPlaying(robot.id)?.source === 'noise' ? musicStopsIn(robot.id) : 0), FADE_SECONDS)
  event.node.req.on('close', () => stream.destroy())
  setHeader(event, 'content-type', 'application/octet-stream')
  return sendStream(event, stream)
})
