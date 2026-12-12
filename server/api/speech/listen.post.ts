import { transcribe } from '../../utils/speech'

// Transcribes a recording made in the browser, to try Whisper's model and language settings.
export default defineEventHandler(async (event) => {
  const audio = await readRawBody(event, false)
  if (!audio?.length) throw createError({ statusCode: 400, statusMessage: 'No recording arrived.' })
  const { model, language } = getQuery(event)
  return transcribe(audio, { model: model ? String(model) : undefined, language: language ? String(language) : undefined })
})
