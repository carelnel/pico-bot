import { z } from 'zod'
import { soundModeKeys } from '../../../shared/settings'
import { setSoundMode, soundNow } from '../../utils/notify'
import { getRobot } from '../../utils/robots'
import { settingsFor, updateSection } from '../../utils/settings'

const body = z.object({
  mode: z.enum(soundModeKeys).optional(),
  /** Go back to normal after this long. */
  forMinutes: z.number().min(1).max(24 * 60).optional(),
  muted: z.boolean().optional(),
  /** Which robot. Without one: all of them. */
  robot: z.string().max(64).optional(),
})

// The quick controls: mute, and how a robot's alerts reach you (out loud, softly, only shown, do not disturb).
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Not a sound mode.' })
  const { mode, forMinutes, muted } = parsed.data
  const robotId = parsed.data.robot ? getRobot(parsed.data.robot).id : null
  if (muted !== undefined) updateSection('sound', { muted }, robotId)
  if (mode) await setSoundMode(robotId, mode, forMinutes ? forMinutes * 60 : undefined)
  const settings = settingsFor(robotId)
  return { ...soundNow(settings), settings: settings.sound }
})
