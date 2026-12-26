// Demo mode: taking the robot somewhere to show it off. Three things live here as plain data, so
// the portal's preview, the server and the firmware all agree:
//
//  - the show: a short routine the robot plays by itself, written as a "score" of small steps that
//    firmware/show.py plays without the server (a phone hotspot may be slow, or gone);
//  - what stays private in front of an audience: which voice commands, AI actions and alerts are
//    about the owner's own life (calendar, reminders, lists, memories, messages);
//  - the words for the readiness check.
import { chestAnimations } from './chest'
import { clockFaceKeys } from './clock'
import { expressionKeys, gestureKeys } from './face'
import { framesToHex, marqueeFrames } from './marquee'
import { pictureIdPattern } from './picture'
import type { AlertKind } from './settings'

// --- The show -----------------------------------------------------------------------------------

/**
 * One step of the show. The first item says what it is:
 *  f face (an expression)         c chest animation          m chest frames (hex, ms a frame)
 *  g gesture (arms)               t words on the face        n the "thinking" network, 1 or 0
 *  p a picture on its face (its id)
 *  k a clock face ('' = its own)  b beeps (Hz, ms, Hz, ms…)  l look (x, y)
 *  w wait (ms)
 * Steps run one after the other without a pause; only `w` takes time.
 */
export type ShowStep =
  | ['f', string]
  | ['c', string]
  | ['m', string, number]
  | ['g', string]
  | ['t', ...string[]]
  | ['n', 0 | 1]
  | ['k', string]
  | ['p', string]
  | ['b', ...number[]]
  | ['l', number, number]
  | ['w', number]

export interface ShowAct {
  /** The act's key. */
  k: string
  /** What the robot must have for the act to make sense: 'clock' (the time, from the server). Left out when nothing. */
  n?: 'clock'
  /** The steps. */
  s: ShowStep[]
}
export type ShowScore = ShowAct[]

export const showActs = [
  { key: 'hello', label: 'Waking up', blurb: 'It wakes, spots the audience and waves hello.', uses: ['face', 'chest', 'arms', 'beeps'] },
  { key: 'feelings', label: 'Feelings', blurb: 'A run through its faces: in love, thrilled, cross, sad, dizzy, cheeky.', uses: ['face', 'chest', 'arms'] },
  { key: 'think', label: 'Thinking', blurb: 'The little neural network lights up, then: an idea!', uses: ['face', 'chest', 'arms', 'beeps'] },
  { key: 'lights', label: 'Chest light show', blurb: 'Fireworks, a rocket, rain and sunshine, then your message scrolls across its chest.', uses: ['chest', 'face'] },
  { key: 'clock', label: 'Clock and weather', blurb: 'Its face turns into a watch, then into the weather outside.', uses: ['face'] },
  { key: 'dance', label: 'Dance', blurb: 'Arms going, music on its chest and a little tune.', uses: ['arms', 'chest', 'face', 'beeps'] },
  { key: 'bye', label: 'Goodbye', blurb: 'A wink, a wave and a few last words.', uses: ['face', 'chest', 'arms'] },
] as const
export type ShowActKey = (typeof showActs)[number]['key']
export const showActKeys = showActs.map((a) => a.key) as [ShowActKey, ...ShowActKey[]]

export interface ShowOptions {
  /** Which acts, in the order of `showActs`. Empty means all of them. */
  acts?: readonly string[]
  /** A word or two on its face when it says hello. */
  greeting?: string
  /** Scrolls across the chest in the light show. */
  message?: string
  /** A word or two on its face at the end. */
  farewell?: string
  /** The clock face for the "clock" act ('' = the one it rests with). */
  clockFace?: string
  /** A picture (a logo) it wears after it says hello, and once more at the end. */
  picture?: string
}

/** Words for the face: capitals, at most twelve characters a line, at most two lines. */
export function faceWords(text: string | undefined, fallback: string): string[] {
  const clean = (text ?? '').toUpperCase().replace(/[^A-Z0-9 !?.,'\-:+]/g, ' ').replace(/\s+/g, ' ').trim() || fallback
  if (clean.length <= 12) return [clean]
  // Two lines, split at the space nearest the middle.
  const words = clean.split(' ')
  let first = ''
  while (words.length > 1 && (first + ' ' + words[0]).trim().length <= 12) first = (first + ' ' + words.shift()).trim()
  if (!first) first = words.shift()!.slice(0, 12)
  return [first.slice(0, 12), words.join(' ').slice(0, 12)]
}

const SCROLL_MS = 70
const tune = (...notes: [hz: number, ms: number][]): ShowStep => ['b', ...notes.flat()]

/** The show as the robot plays it. The same list drives the portal's preview. */
export function buildShow(options: ShowOptions = {}): ShowScore {
  const wanted = options.acts?.length ? options.acts : showActKeys
  const message = (options.message ?? '').trim() || 'HELLO!'
  const scroll = marqueeFrames(message.slice(0, 28))
  const clockFace = options.clockFace && (clockFaceKeys as readonly string[]).includes(options.clockFace) ? options.clockFace : ''
  const logo = (ms: number): ShowStep[] => (options.picture && pictureIdPattern.test(options.picture) ? [['p', options.picture], ['c', 'sparkle'], ['w', ms]] : [])
  const all: Record<ShowActKey, ShowAct> = {
    hello: {
      k: 'hello',
      s: [
        ['f', 'sleepy'], ['c', 'sleeping'], ['g', 'center'], ['w', 1600],
        ['f', 'surprised'], ['c', 'notification'], tune([660, 90], [990, 140]), ['w', 1000],
        ['f', 'happy'], ['c', 'happy'], ['g', 'wave'], ['w', 1900],
        ['t', ...faceWords(options.greeting, 'HI!')], ['w', 1700],
        ...logo(3200),
        ['f', 'happy'], ['c', 'heartbeat'], ['w', 900],
      ],
    },
    feelings: {
      k: 'feelings',
      s: [
        ['f', 'love'], ['c', 'love'], ['w', 1900],
        ['f', 'excited'], ['c', 'sparkle'], ['g', 'cheer'], ['w', 2100],
        ['f', 'surprised'], ['c', 'star'], ['w', 1300],
        ['f', 'angry'], ['c', 'warning'], ['g', 'flap'], ['w', 1700],
        ['f', 'sad'], ['c', 'sad'], ['g', 'droop'], ['w', 1900],
        ['f', 'dizzy'], ['c', 'scan'], ['g', 'center'], ['w', 1900],
        ['f', 'shy'], ['c', 'heartbeat'], ['w', 1500],
        ['f', 'wink'], ['c', 'happy'], ['w', 1500],
      ],
    },
    think: {
      k: 'think',
      s: [
        ['f', 'thinking'], ['c', 'thinking'], ['w', 1200],
        ['n', 1], ['w', 3600],
        ['n', 0], ['f', 'excited'], ['c', 'sparkle'], tune([880, 80], [1175, 80], [1568, 170]), ['g', 'cheer'], ['w', 2200],
      ],
    },
    lights: {
      k: 'lights',
      s: [
        ['f', 'excited'], ['c', 'firework'], ['l', 0, 6], ['w', 2400],
        ['c', 'rocket'], ['l', 0, -6], ['w', 2200],
        ['f', 'surprised'], ['c', 'rain'], ['l', -9, 0], ['w', 1800],
        ['f', 'happy'], ['c', 'sun'], ['l', 9, 0], ['w', 1800],
        ['l', 0, 6], ['m', framesToHex(scroll), SCROLL_MS], ['w', scroll.length * SCROLL_MS + 200],
        ['c', 'heartbeat'], ['w', 300],
      ],
    },
    clock: {
      k: 'clock',
      n: 'clock',
      s: [
        ['c', 'heartbeat'], ['k', clockFace], ['w', 3800],
        ['k', 'weather'], ['c', 'weather'], ['w', 3800],
        ['f', 'happy'], ['c', 'heartbeat'], ['w', 700],
      ],
    },
    dance: {
      k: 'dance',
      s: [
        ['f', 'excited'], ['c', 'music'], ['g', 'dance'],
        tune([523, 130], [659, 130], [784, 130], [1047, 200], [784, 130], [1047, 260]), ['w', 1300],
        ['f', 'happy'], ['g', 'dance'], ['w', 1900],
        ['f', 'excited'], ['g', 'cheer'], tune([1047, 120], [1319, 240]), ['w', 1700],
      ],
    },
    bye: {
      k: 'bye',
      s: [
        ['f', 'wink'], ['c', 'love'], ['g', 'wave'], ['w', 2100],
        ['t', ...faceWords(options.farewell, 'BYE!')], ['w', 1700],
        ...logo(2600),
        ['f', 'happy'], ['c', 'heartbeat'], ['g', 'center'], ['w', 600],
      ],
    },
  }
  return showActKeys.filter((k) => wanted.includes(k)).map((k) => all[k])
}

/** How long an act (or the whole show) takes, in milliseconds. */
export const actMs = (act: ShowAct): number => act.s.reduce((sum, step) => sum + (step[0] === 'w' ? step[1] : 0), 0)
export const showMs = (score: ShowScore): number => score.reduce((sum, act) => sum + actMs(act), 0)

/** What is wrong with a score, or null. The server checks what it sends; a test checks every act. */
export function showProblem(score: ShowScore): string | null {
  const chests = new Set<string>(chestAnimations.map((a) => a.key))
  for (const act of score) {
    for (const step of act.s) {
      const [op, a] = step
      if (op === 'f' && !(expressionKeys as readonly string[]).includes(a)) return `${act.k}: no face called ${a}`
      if (op === 'c' && !chests.has(a)) return `${act.k}: no chest animation called ${a}`
      if (op === 'g' && !(gestureKeys as readonly string[]).includes(a)) return `${act.k}: no gesture called ${a}`
      if (op === 'k' && a !== '' && !(clockFaceKeys as readonly string[]).includes(a)) return `${act.k}: no clock face called ${a}`
      if (op === 'p' && !pictureIdPattern.test(a)) return `${act.k}: that is not a picture`
      if (op === 'm' && !/^([0-9a-f]{16})+$/.test(a)) return `${act.k}: chest frames are not rows of hex`
      if (op === 't' && step.slice(1).some((line) => String(line).length > 12)) return `${act.k}: a line of words is too long for the face`
      if (op === 'b' && (step.length % 2 !== 1 || step.slice(1).some((n) => typeof n !== 'number' || n <= 0))) return `${act.k}: beeps are pairs of Hz and ms`
      if (op === 'w' && !(a > 0 && a <= 60_000)) return `${act.k}: a wait of ${a} ms`
    }
  }
  return null
}

// --- What stays private -------------------------------------------------------------------------

/** The groups on the Demo page: each can be kept private or left open. */
export const privateGroups = [
  { key: 'calendar', label: 'Calendar', blurb: 'What\'s on today, your next meeting, the morning briefing, meeting alerts.' },
  { key: 'reminders', label: 'Reminders and alarms', blurb: 'The ones you set before the demo: it won\'t read them out, ring them or change them.' },
  { key: 'lists', label: 'Your lists', blurb: 'It won\'t read them out, and nobody can add to them or clear them.' },
  { key: 'memory', label: 'Memories and diary', blurb: 'What it knows about you stays out of its answers, birthdays included, and it learns nothing new from the room.' },
  { key: 'messages', label: 'Messages from other systems', blurb: 'Home Assistant, scripts and anything else that sends it a message.' },
] as const
export type PrivateGroup = (typeof privateGroups)[number]['key']
export const privateGroupKeys = privateGroups.map((g) => g.key) as [PrivateGroup, ...PrivateGroup[]]
export type Hidden = Record<PrivateGroup, boolean>

/** Built-in voice commands that read out, or change, something of the owner's. */
export const privateCommands: Record<string, PrivateGroup> = {
  agenda_today: 'calendar', agenda_tomorrow: 'calendar', next_event: 'calendar', briefing: 'calendar', event_add: 'calendar', event_cancel: 'calendar', event_move: 'calendar', event_undo: 'calendar', day_summary: 'calendar',
  remind_list: 'reminders', alarm_list: 'reminders', alarm_set: 'reminders', alarm_cancel: 'reminders', remind_cancel: 'reminders', remind_back: 'reminders', missed: 'reminders',
  habit_new: 'reminders', habit_done: 'reminders', habit_list: 'reminders', habit_stop: 'reminders',
  list_add: 'lists', list_read: 'lists', list_remove: 'lists', list_clear: 'lists',
  list_new: 'lists', list_names: 'lists', list_rename: 'lists', list_delete: 'lists', list_undo: 'lists', list_unknown: 'lists',
  remember: 'memory', recall: 'memory', forget: 'memory', birthday_add: 'memory', dates_in: 'memory',
  announce: 'messages',
}

/** Commands nobody in an audience should be able to give, whatever is kept private. */
export const ownerOnlyCommands = ['home_do', 'home_scene', 'home_ask', 'update_self', 'update_all', 'room_do', 'room_set', 'address', 'network', 'portal']

/** A reminder set during a demo ("remind me in a minute to clap") is part of the fun, if it is soon. */
export const DEMO_REMINDER_MINUTES = 60

/** Whether a date somebody asks about is a person's birthday (the owner's, or one it was told), not the robot's own. */
export const somebodysBirthday = (text?: string | null): boolean => /\b(birthday|anniversary)\b/i.test(text ?? '') && !/^\s*your (own )?birthday\s*$/i.test(text ?? '')

/**
 * Whether a built-in command is off limits during a demo. `soon` is, for a reminder being set, how
 * many minutes away it is; `justMade` is true when it cancels the thing that was made a moment ago;
 * `text` is what a countdown is to.
 */
export function privateCommand(key: string, hidden: Hidden, detail: { minutes?: number | null; justMade?: boolean; text?: string | null } = {}): boolean {
  if (ownerOnlyCommands.includes(key)) return true
  // "How long until Anna's birthday?" would tell the room when it is, and "my birthday" the
  // owner's. Counting down to Christmas or to Friday gives nothing away, and neither does the
  // robot's own birthday ("your birthday").
  if ((key === 'days_until' || key === 'countdown_pin') && hidden.memory && somebodysBirthday(detail.text)) return true
  if (key === 'remind_set') return hidden.reminders && !(detail.minutes != null && detail.minutes <= DEMO_REMINDER_MINUTES)
  if ((key === 'remind_cancel' || key === 'alarm_cancel') && detail.justMade) return false
  const group = privateCommands[key]
  return Boolean(group && hidden[group])
}

/** What the AI may not do during a demo, by the action's type. */
export const privateActions: Record<string, PrivateGroup> = {
  calendar_event: 'calendar',
  alarm: 'reminders',
  shopping_add: 'lists',
  todo_add: 'lists',
  remember: 'memory',
  forget: 'memory',
}

/** Alerts that are about the owner's own day. Held until the demo is over, then told as usual. */
export const privateAlerts: Partial<Record<AlertKind, PrivateGroup>> = {
  calendar: 'calendar',
  briefing: 'calendar',
  reminder: 'reminders',
  alarm: 'reminders',
  message: 'messages',
}

/** The plain line for "that's private" (a personality may word its own under the key `private`). */
export const PRIVATE_REPLY_KEY = 'private'

/** Whether the demo switch is on right now (a switch with an end time goes off by itself). */
export function demoSwitchedOn(demo: { on: boolean; until: string }, now = Date.now()): boolean {
  return demo.on && !(demo.until && Date.parse(demo.until) <= now)
}
