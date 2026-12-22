import { z } from 'zod'
import { speechJson } from '../../../utils/speech'

// Fetches a Piper voice from a link to its .onnx file (its .onnx.json is expected next to it).
export default defineEventHandler(async (event) => {
  const parsed = z.object({ url: z.string().trim().url().max(600), name: z.string().trim().max(80).optional() }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Paste the link to the voice\'s .onnx file.' })
  return speechJson('/tts/voice-from-link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(parsed.data) })
})
