import { startWakeServer } from '../utils/wake'

// Robots that listen for a wake word stream their microphone to this port (8097, or WAKE_PORT).
export default defineNitroPlugin(() => {
  startWakeServer()
})
