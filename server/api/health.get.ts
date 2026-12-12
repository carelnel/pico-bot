import { speechStatus } from '../utils/speech'

export default defineEventHandler(async () => {
  const speech = await speechStatus()
  return { ok: true, version: useRuntimeConfig().public.version, speech: speech.ok }
})
