import { z } from 'zod'
import { parseWhen } from '../../../shared/when'
import { parseDuration } from '../../../shared/commands'
import { zonedDate } from '../../../shared/clock'
import { addReminder, fromWallClock } from '../../utils/reminders'
import { getRobot } from '../../utils/robots'

const body = z.object({
  kind: z.enum(['reminder', 'alarm', 'timer']).default('reminder'),
  /** Either plain words ("call mum at 3pm", "pasta 10 minutes")... */
  say: z.string().trim().max(200).optional(),
  /** ...or the pieces. */
  text: z.string().trim().max(200).optional(),
  at: z.string().optional(),
  seconds: z.number().min(1).max(7 * 86400).optional(),
  repeat: z.enum(['', 'daily', 'weekdays', 'weekends', 'weekly']).default(''),
  robotId: z.string().nullable().optional(),
})

// A new reminder, alarm or timer from the portal. "say" takes it the way you'd say it out loud.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'That isn\'t a reminder.' })
  const b = parsed.data
  if (b.robotId) getRobot(b.robotId)
  let { text = '', repeat } = b
  let due: Date | null = b.at && !Number.isNaN(Date.parse(b.at)) ? new Date(b.at) : null
  let seconds = b.seconds ?? null
  if (b.say) {
    if (b.kind === 'timer') {
      const m = b.say.match(/^(.*?)(?:\bfor\b|\bin\b)?\s*((?:\d|a |an |one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|half).*)$/i)
      seconds = parseDuration(m?.[2] ?? b.say)
      text = (m?.[1] ?? '').replace(/\btimer\b/gi, '').trim()
      if (!seconds) throw createError({ statusCode: 400, statusMessage: 'How long? Try "pasta 10 minutes".' })
    } else {
      const when = parseWhen(b.say, zonedDate(timeZone()))
      if (!when) throw createError({ statusCode: 400, statusMessage: 'When? Try "call mum at 3pm" or "stretch in 20 minutes".' })
      due = fromWallClock(when.at)
      repeat = when.repeat
      text = when.rest
    }
  }
  if (b.kind === 'timer') {
    if (!seconds) throw createError({ statusCode: 400, statusMessage: 'A timer needs a length.' })
    due = new Date(Date.now() + seconds * 1000)
  } else if (seconds && !due) due = new Date(Date.now() + seconds * 1000)
  if (!due) throw createError({ statusCode: 400, statusMessage: 'Pick a time.' })
  if (due.getTime() < Date.now() - 60_000 && !repeat) throw createError({ statusCode: 400, statusMessage: 'That time has already gone.' })
  return addReminder({ robotId: b.robotId ?? null, kind: b.kind, text, dueAt: due, repeat, seconds: b.kind === 'timer' ? seconds : null, source: 'portal' })
})
