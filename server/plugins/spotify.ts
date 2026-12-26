import { speakerChanged } from '../utils/music'
import { keepSpeaker, onSpeakerChange, stopSpeaker } from '../utils/soloist'

// Spotify on the robot's own speaker, while that is switched on (server/utils/soloist.ts).
export default defineNitroPlugin((nitro) => {
  onSpeakerChange(speakerChanged)
  const timer = setInterval(() => void keepSpeaker(), 5000)
  timer.unref()
  nitro.hooks.hook('close', () => {
    clearInterval(timer)
    stopSpeaker()
  })
})
