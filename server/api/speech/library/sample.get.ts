import { VOICE_KEY, librarySound, wanted } from '../../../utils/voiceLibrary'

// The recorded sample of a voice in Piper's collection, so it can be heard before it is downloaded.
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const speaker = Number(query.speaker ?? 0)
  if (!Number.isInteger(speaker) || speaker < 0 || speaker > 5000) throw createError({ statusCode: 400, statusMessage: 'That isn\'t a speaker.' })
  return librarySound(event, `/sample?key=${encodeURIComponent(wanted(query.key, VOICE_KEY, 'a voice name'))}&speaker=${speaker}`)
})
