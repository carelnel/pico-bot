import { z } from 'zod'
import { effectsSchema } from '../../../shared/effects'
import { spokenWordsSchema } from '../../../shared/pronounce'
import { synthesize } from '../../utils/speech'

const body = z.object({ text: z.string().min(1).max(1000), voice: z.string().optional(), speaker: z.number().int().min(0).optional(), speed: z.number().min(0.5).max(2).optional(), effects: effectsSchema.nullable().optional(), words: spokenWordsSchema.optional() })

// A voice sample for the browser to play. `effects` tries robot effects without saving them (null: none), `words` a list of words to say differently.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Not valid' })
  const wav = await synthesize(parsed.data.text, parsed.data)
  setHeader(event, 'content-type', 'audio/wav')
  return wav
})
