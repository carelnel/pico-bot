// What a command of your own can do besides answering: a list of steps, done one after the other.
// "Good night" dims the robot, sets the alarm, starts the rain and calls the lights. The steps are
// picked from this list in the portal (Things to say -> Your own), never typed as code.
import { z } from 'zod'

// (The sound modes of shared/settings.ts, which itself needs this file.)
const modes = ['normal', 'soft', 'visual', 'dnd'] as const
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time like 07:30')
export const webAddress = z.string().trim().max(500).refine((u) => !u || /^https?:\/\/\S+$/.test(u), 'An address starts with http:// or https://')

export const stepSchema = z.discriminatedUnion('do', [
  /** Its face and chest brightness, in percent. */
  z.object({ do: z.literal('dim'), level: z.number().int().min(5).max(100) }),
  z.object({ do: z.literal('volume'), level: z.number().int().min(0).max(100) }),
  /** A sound mode, for a while or (0) until changed back. */
  z.object({ do: z.literal('mode'), mode: z.enum(modes), minutes: z.number().int().min(0).max(1440) }),
  /** The next time it is this late. With `workdays`, only when that is a Monday to Friday. */
  z.object({ do: z.literal('alarm'), at: hhmm, workdays: z.boolean() }),
  z.object({ do: z.literal('timer'), minutes: z.number().int().min(1).max(600) }),
  /** The same words as after "play": a station, a playlist, a song. Empty: whatever it plays by itself. */
  z.object({ do: z.literal('music'), what: z.string().trim().max(120) }),
  z.object({ do: z.literal('music_stop') }),
  z.object({ do: z.literal('call'), method: z.enum(['GET', 'POST']), url: webAddress, body: z.string().max(2000) }),
  /** One of its built-in commands; what it answers is said along with the rest. */
  z.object({ do: z.literal('ask'), text: z.string().trim().max(120) }),
  z.object({ do: z.literal('sleep') }),
])
export type Step = z.infer<typeof stepSchema>
export type StepKind = Step['do']
export const MAX_STEPS = 10

export const stepKinds: { key: StepKind; label: string; hint: string; make: () => Step }[] = [
  { key: 'dim', label: 'Set the brightness', hint: 'Its face and its chest lights. They stay that way until something changes them back.', make: () => ({ do: 'dim', level: 20 }) },
  { key: 'volume', label: 'Set the volume', hint: 'How loud it is from then on.', make: () => ({ do: 'volume', level: 40 }) },
  { key: 'mode', label: 'Change the sound mode', hint: 'Soft, only showing things, or do not disturb.', make: () => ({ do: 'mode', mode: 'soft', minutes: 0 }) },
  { key: 'alarm', label: 'Set an alarm', hint: 'For the next time it is that late. One that is already set isn\'t set twice.', make: () => ({ do: 'alarm', at: '07:00', workdays: false }) },
  { key: 'timer', label: 'Start a timer', hint: 'Counts down and rings.', make: () => ({ do: 'timer', minutes: 10 }) },
  { key: 'music', label: 'Play music', hint: 'What you would say after "play". Needs something set up on the Music page.', make: () => ({ do: 'music', what: '' }) },
  { key: 'music_stop', label: 'Stop the music', hint: '', make: () => ({ do: 'music_stop' }) },
  { key: 'call', label: 'Call a web address', hint: 'Lights, a plug, a script: anything that listens to one. The server calls it, not the robot, and waits up to six seconds.', make: () => ({ do: 'call', method: 'POST', url: '', body: '' }) },
  { key: 'ask', label: 'Something it already knows', hint: 'One of its built-in commands. Its answer is said after yours.', make: () => ({ do: 'ask', text: 'What\'s the weather tomorrow?' }) },
  { key: 'sleep', label: 'Go to sleep', hint: 'After everything has been said.', make: () => ({ do: 'sleep' }) },
]

const modeWords: Record<(typeof modes)[number], string> = { normal: 'talks normally again', soft: 'speaks softly', visual: 'only shows things', dnd: 'goes on do not disturb' }
const forWords = (minutes: number) => (!minutes ? '' : minutes % 60 ? ` for ${minutes} minutes` : ` for ${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`)

/** One step in a few words: "sets an alarm for 07:00". */
export function describeStep(s: Step): string {
  switch (s.do) {
    case 'dim': return `sets its brightness to ${s.level}%`
    case 'volume': return `sets its volume to ${s.level}%`
    case 'mode': return `${modeWords[s.mode]}${forWords(s.minutes)}`
    case 'alarm': return `sets an alarm for ${s.at}${s.workdays ? ' when that is a weekday' : ''}`
    case 'timer': return `starts a timer of ${s.minutes} ${s.minutes === 1 ? 'minute' : 'minutes'}`
    case 'music': return s.what ? `plays ${s.what}` : 'plays music'
    case 'music_stop': return 'stops the music'
    case 'call': return `calls ${s.url.replace(/^https?:\/\//, '').split(/[/?]/)[0] || 'a web address'}`
    case 'ask': return `answers "${s.text}"`
    case 'sleep': return 'goes to sleep'
  }
}

/** A step that is still missing something: what, in words. */
export function stepMissing(s: Step): string | null {
  if (s.do === 'call' && !s.url) return 'Fill in the web address, or remove that step.'
  if (s.do === 'call' && !webAddress.safeParse(s.url).success) return 'A web address starts with http:// or https://.'
  if (s.do === 'ask' && !s.text.trim()) return 'Pick what it should answer, or remove that step.'
  if (s.do === 'alarm' && !hhmm.safeParse(s.at).success) return 'Fill in the time of the alarm.'
  return null
}

/** Ready-made beginnings: tapped, they become a command to change to taste. */
export const routineIdeas: { key: string; label: string; phrases: string[]; reply: string; expression: string; chest: string; gesture: string; steps: Step[] }[] = [
  { key: 'night', label: 'Good night', phrases: ['good night', 'time for bed'], reply: 'Good night. Sleep well.', expression: 'sleepy', chest: 'night', gesture: 'none', steps: [{ do: 'music_stop' }, { do: 'alarm', at: '07:00', workdays: true }, { do: 'sleep' }] },
  { key: 'morning', label: 'Good morning', phrases: ['good morning'], reply: 'Good morning!', expression: 'happy', chest: 'sun', gesture: 'wave', steps: [{ do: 'mode', mode: 'normal', minutes: 0 }, { do: 'ask', text: 'Brief me' }] },
  { key: 'film', label: 'Movie time', phrases: ['movie time', 'start the movie'], reply: 'Enjoy the film!', expression: 'excited', chest: 'star', gesture: 'none', steps: [{ do: 'music_stop' }, { do: 'mode', mode: 'dnd', minutes: 120 }] },
  { key: 'work', label: 'Start work', phrases: ['start work', 'time to work'], reply: 'Right, let\'s go.', expression: 'happy', chest: 'check', gesture: 'none', steps: [{ do: 'mode', mode: 'soft', minutes: 0 }, { do: 'ask', text: 'What\'s on today?' }] },
]

interface WithCall { url: string; method: 'GET' | 'POST'; body: string; steps: Step[] }
/** Until 0.18 a command could call one address, kept beside its answer. Now that is a step like any other, and the first one. */
export function stepsOf(c: WithCall): Step[] {
  return c.url ? [{ do: 'call', method: c.method, url: c.url, body: c.body }, ...c.steps] : c.steps
}
export const withSteps = <T extends WithCall>(c: T): T => (c.url ? { ...c, url: '', method: 'GET', body: '', steps: stepsOf(c) } : c)

export const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** "every day at 22:30", "Mon, Wed at 08:00". Empty when it has no time of its own. */
export function scheduleWords(c: { at: string; days: number[] }): string {
  if (!c.at || !c.days.length) return ''
  const days = [...c.days].sort()
  const key = days.join('')
  const which = key === '0123456' ? 'every day' : key === '12345' ? 'every weekday' : key === '06' ? 'at the weekend' : [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => dayNames[d]).join(', ')
  return `${which} at ${c.at}`
}
