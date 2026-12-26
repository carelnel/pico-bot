import { micWav } from '../../../../utils/mic'
import { getRobot } from '../../../../utils/robots'

// The recording, exactly as loud as the robot heard it, for playing in the browser.
export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id')!
  getRobot(id)
  const wav = micWav(id)
  if (!wav) throw createError({ statusCode: 404, statusMessage: 'There is no recording any more. Make a new one.' })
  setHeader(event, 'content-type', 'audio/wav')
  setHeader(event, 'cache-control', 'no-store')
  return wav
})
