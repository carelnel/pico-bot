import { authenticateRobot } from '../../../utils/robots'
import { takeClip } from '../../../utils/speech'

// A reply's voice, as raw 16-bit mono samples the robot can pour straight into its speaker.
export default defineEventHandler((event) => {
  authenticateRobot(event)
  const clip = takeClip(getRouterParam(event, 'id') ?? '')
  if (!clip) throw createError({ statusCode: 404, statusMessage: 'That sound has expired.' })
  setHeader(event, 'content-type', 'application/octet-stream')
  setHeader(event, 'content-length', clip.pcm.length)
  setHeader(event, 'x-sample-rate', clip.sampleRate)
  return clip.pcm
})
