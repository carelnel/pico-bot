import { z } from 'zod'
import { alertKindKeys } from '../../../shared/settings'
import { alert } from '../../utils/notify'

const samples: Record<string, { text: string; scroll: string; chest: string; expression: 'happy' | 'excited' | 'surprised' }> = {
  timer: { text: 'Your timer is done!', scroll: 'Timer done', chest: 'timer', expression: 'excited' },
  alarm: { text: 'Wakey wakey. This is your alarm.', scroll: 'Alarm', chest: 'alarm', expression: 'excited' },
  reminder: { text: 'A reminder: water the plants.', scroll: 'Water the plants', chest: 'notification', expression: 'happy' },
  calendar: { text: 'Stand-up starts in ten minutes.', scroll: 'Stand-up 10 min', chest: 'calendar', expression: 'surprised' },
  briefing: { text: 'Good morning. Here is your day: sunny, and nothing in the calendar.', scroll: 'Good morning', chest: 'calendar', expression: 'happy' },
  message: { text: 'The washing machine is done.', scroll: 'Washing done', chest: 'notification', expression: 'surprised' },
  weather: { text: 'Heads up, it looks like rain within the hour.', scroll: 'Rain soon', chest: 'rain', expression: 'surprised' },
  wellbeing: { text: 'You\'ve been at it a while. Time for a stretch?', scroll: 'Break?', chest: 'cup', expression: 'happy' },
  chime: { text: 'It\'s three o\'clock.', scroll: '3:00', chest: 'notification', expression: 'happy' },
  chatter: { text: 'I was just thinking about clouds.', scroll: 'Hmm', chest: 'thinking', expression: 'happy' },
}

// "Try it" on the Sound & alerts page: sends a sample alert the way it would really arrive now.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ kind: z.enum(alertKindKeys), robotId: z.string().optional() }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Which kind of alert?' })
  const s = samples[parsed.data.kind]!
  const delivered = await alert({ kind: parsed.data.kind, text: s.text, scroll: s.scroll, chest: s.chest, expression: s.expression, robotId: parsed.data.robotId ?? null, phone: false })
  return { delivered }
})
