import { speechJson } from '../../../utils/speech'

// Removes a voice from the server's disk. A robot or character that used it goes back to the main voice.
export default defineEventHandler((event) => {
  const key = getRouterParam(event, 'key')!
  if (key === getSettings().voice.ttsVoice) throw createError({ statusCode: 400, statusMessage: 'That is the voice in use. Pick another voice first.' })
  return speechJson(`/tts/voices/${encodeURIComponent(key)}`, { method: 'DELETE' })
})
