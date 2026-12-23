import { speechJson } from '../../utils/speech'

// Loads (and if needed downloads) a Whisper model now, so the first question isn't slow.
export default defineEventHandler(async (event) => {
  const { model } = ((await readBody(event)) ?? {}) as { model?: string }
  if (model !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String(model))) throw createError({ statusCode: 400, statusMessage: 'That isn\'t a Whisper model name.' })
  return speechJson(`/stt/preload?model=${encodeURIComponent(model ?? 'base')}`, { method: 'POST' })
})
