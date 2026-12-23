import { sendStream } from 'h3'
import { authenticateRobot } from '../../../utils/robots'
import { MusicError, pcmStream, trackPath } from '../../../utils/music'

// One song from the music folder, as plain sound for the robot's speaker.
export default defineEventHandler((event) => {
  // Only a paired robot: each of these starts ffmpeg on the server.
  authenticateRobot(event)
  const path = trackPath(String(getQuery(event).id ?? ''))
  if (!path) throw createError({ statusCode: 404, statusMessage: 'That song is not in the music folder (any more).' })
  try {
    const { stream, stop } = pcmStream(path, false)
    event.node.req.on('close', stop)
    setHeader(event, 'content-type', 'application/octet-stream')
    return sendStream(event, stream)
  } catch (error) {
    throw createError({ statusCode: 503, statusMessage: error instanceof MusicError ? error.message : 'The song could not be played.' })
  }
})
