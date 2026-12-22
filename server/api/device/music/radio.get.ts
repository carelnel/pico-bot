import { sendStream } from 'h3'
import { MusicError, pcmStream } from '../../../utils/music'
import { getSettings } from '../../../utils/settings'

// A radio station, as plain sound for the robot's speaker. It runs until the robot hangs up.
export default defineEventHandler((event) => {
  const station = getSettings().music.stations[Number(getQuery(event).i)]
  if (!station) throw createError({ statusCode: 404, statusMessage: 'There is no such station.' })
  try {
    const { stream, stop } = pcmStream(station.url, true)
    event.node.req.on('close', stop)
    setHeader(event, 'content-type', 'application/octet-stream')
    return sendStream(event, stream)
  } catch (error) {
    throw createError({ statusCode: 503, statusMessage: error instanceof MusicError ? error.message : 'The station could not be played.' })
  }
})
