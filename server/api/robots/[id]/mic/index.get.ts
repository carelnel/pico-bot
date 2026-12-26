import { micStatus } from '../../../../utils/mic'
import { getRobot } from '../../../../utils/robots'

// How the listening is going: the level so far, and afterwards what it says about the microphone.
export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id')!
  getRobot(id)
  return { check: micStatus(id) }
})
