import { listRobots } from '../../../utils/robots'
import { baseSettings, settingsFor } from '../../../utils/settings'
import { speechJson } from '../../../utils/speech'

// Removes a voice from the server's disk. A character that used it goes back to the robot's own voice.
export default defineEventHandler((event) => {
  const key = getRouterParam(event, 'key')!
  const user = listRobots('paired').find((r) => settingsFor(r.id).voice.ttsVoice === key)
  if (user || baseSettings().voice.ttsVoice === key) throw createError({ statusCode: 400, statusMessage: user ? `That is ${user.name}'s voice. Pick another voice first.` : 'That is the voice new robots start with, so it stays.' })
  return speechJson(`/tts/voices/${encodeURIComponent(key)}`, { method: 'DELETE' })
})
