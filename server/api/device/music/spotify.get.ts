import { sendStream } from 'h3'
import { authenticateRobot } from '../../../utils/robots'
import { SpeakerError, speakerRobotId, speakerStream } from '../../../utils/soloist'

// What Spotify plays on the robot's own speaker, for the one robot that was chosen for it.
export default defineEventHandler((event) => {
  const robot = authenticateRobot(event)
  if (speakerRobotId() !== robot.id) throw createError({ statusCode: 404, statusMessage: 'Spotify doesn\'t play on this robot.' })
  try {
    const stream = speakerStream()
    event.node.req.on('close', () => stream.destroy())
    setHeader(event, 'content-type', 'application/octet-stream')
    return sendStream(event, stream)
  } catch (error) {
    throw createError({ statusCode: 503, statusMessage: error instanceof SpeakerError ? error.message : 'Spotify could not be played.' })
  }
})
