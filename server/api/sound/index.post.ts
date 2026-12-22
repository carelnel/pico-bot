import { z } from 'zod'
import { soundModeKeys } from '../../../shared/settings'
import { setSoundMode, soundNow } from '../../utils/notify'

const body = z.object({
  mode: z.enum(soundModeKeys).optional(),
  /** Go back to normal after this long. */
  forMinutes: z.number().min(1).max(24 * 60).optional(),
  muted: z.boolean().optional(),
})

// The quick controls: mute, and how alerts reach you (out loud, softly, only shown, do not disturb).
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Not a sound mode.' })
  const { mode, forMinutes, muted } = parsed.data
  if (muted !== undefined) updateSection('sound', { muted })
  if (mode) await setSoundMode(mode, forMinutes ? forMinutes * 60 : undefined)
  return { ...soundNow(), settings: getSettings().sound }
})
