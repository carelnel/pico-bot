import { settingsFor } from '../../utils/settings'
import { speechJson } from '../../utils/speech'

// Tries the wake word settings of a robot (?robot=, with what is sent as the query on top, so unsaved changes can be tried) on a recording
// from the browser, or on the phrase spoken by Piper (?say=Hey%20Jarvis).
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const { wake, voice } = settingsFor(q.robot ? String(q.robot) : null)
  const params = new URLSearchParams({
    engine: String(q.engine ?? wake.engine),
    model: String(q.model ?? wake.model),
    phrase: String(q.phrase ?? wake.phrase),
    sensitivity: String(q.sensitivity ?? wake.sensitivity),
    stt_model: voice.sttModel,
    language: voice.language,
    voice: voice.ttsVoice,
  })
  if (q.say) {
    params.set('say', String(q.say))
    return speechJson(`/wake/test?${params}`, { method: 'POST' })
  }
  const audio = await readRawBody(event, false)
  if (!audio?.length) throw createError({ statusCode: 400, statusMessage: 'No recording arrived.' })
  return speechJson(`/wake/test?${params}`, { method: 'POST', body: new Uint8Array(audio), headers: { 'content-type': 'application/octet-stream' } })
})
