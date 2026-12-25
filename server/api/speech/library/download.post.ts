import { z } from 'zod'
import { HF_PATH, HF_REPO, VOICE_KEY, libraryJson } from '../../../utils/voiceLibrary'

const body = z.union([
  z.object({ source: z.literal('official'), key: z.string().regex(VOICE_KEY) }),
  // A stranger's voice is only fetched when the person has read what that means and said yes.
  z.object({ source: z.literal('community'), repo: z.string().regex(HF_REPO), file: z.string().regex(HF_PATH).max(300).endsWith('.onnx'), accept: z.literal(true) }),
])

// Starts a download onto the server. It runs in the background; /api/speech/library/jobs says how far it is.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success || JSON.stringify(parsed.data).includes('..')) throw createError({ statusCode: 400, statusMessage: 'That isn\'t a voice the library can download.' })
  return libraryJson('/download', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(parsed.data) })
})
