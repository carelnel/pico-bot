import { speechJson } from '../../utils/speech'

// Loads (and if needed downloads) a Whisper model now, so the first question isn't slow.
export default defineEventHandler(async (event) => {
  const { model } = (await readBody(event)) as { model?: string }
  return speechJson(`/stt/preload?model=${encodeURIComponent(model ?? 'base')}`, { method: 'POST' })
})
