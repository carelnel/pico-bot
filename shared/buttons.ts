// The three touch buttons on the robot's base: which presses it tells apart, what a press can do,
// and what each one does out of the box. The Buttons page edits this, the server carries it out
// (server/utils/buttons.ts), and the robot does a handful itself, at once (firmware/picobot.py).
import { z } from 'zod'

export const buttonKeys = ['left', 'center', 'right'] as const
export type ButtonKey = (typeof buttonKeys)[number]
/** As you look at the robot. */
export const buttonLabels: Record<ButtonKey, string> = { left: 'Left', center: 'Center', right: 'Right' }

export const pressKeys = ['tap', 'double', 'triple', 'hold'] as const
export type PressKey = (typeof pressKeys)[number]
export const pressLabels: Record<PressKey, string> = { tap: 'Tap', double: 'Double tap', triple: 'Triple tap', hold: 'Press and hold' }

export const buttonActionGroups = ['Talking', 'Everyday', 'Timers & focus', 'Sound & light', 'Music', 'Fun', 'The robot'] as const
export type ButtonActionGroup = (typeof buttonActionGroups)[number]

export interface ButtonAction {
  key: string
  label: string
  group: ButtonActionGroup
  /** What happens, in a line. */
  does: string
  /**
   * Done by the robot itself, at once and also without the server. The others are asked of the
   * server, which answers as if you had said `phrase`.
   */
  robot?: true
  phrase?: string
  /** Said instead when the thing is already on: the same press switches it off. */
  off?: string
  needs?: string
}

export const buttonActions: ButtonAction[] = [
  { key: 'talk', label: 'Talk to it', group: 'Talking', robot: true, does: 'It listens straight away, no wake word needed. Put it on "Press and hold" and it listens for as long as you hold.', needs: 'A microphone' },
  { key: 'converse', label: 'Have a conversation', group: 'Talking', robot: true, does: 'It listens, answers and listens again by itself, until you say nothing or "that\'s all". As the double tap of a button that talks, the single tap still listens at once.', needs: 'A microphone' },
  { key: 'stop', label: 'Stop everything', group: 'Talking', robot: true, does: 'Stops the music, a story, a game or its show.' },
  { key: 'repeat', label: 'Say that again', group: 'Talking', phrase: 'say that again', does: 'Repeats its last answer.' },

  { key: 'weather', label: 'The weather', group: 'Everyday', phrase: 'what\'s the weather like?', does: 'Now and later today.', needs: 'Your place, on Weather & calendar' },
  { key: 'weather_tomorrow', label: 'Tomorrow\'s weather', group: 'Everyday', phrase: 'what\'s the weather tomorrow?', does: 'Tomorrow\'s forecast.', needs: 'Your place, on Weather & calendar' },
  { key: 'umbrella', label: 'What to wear', group: 'Everyday', phrase: 'do I need an umbrella?', does: 'Whether to take an umbrella or a jacket.', needs: 'Your place, on Weather & calendar' },
  { key: 'time', label: 'The time', group: 'Everyday', phrase: 'what time is it?', does: 'Says the time and shows the clock.' },
  { key: 'next_event', label: 'My next event', group: 'Everyday', phrase: 'when is my next meeting?', does: 'What is next in your calendar, and when.', needs: 'A calendar' },
  { key: 'agenda_today', label: 'What\'s on today', group: 'Everyday', phrase: 'what\'s on today?', does: 'Today\'s calendar, in order.', needs: 'A calendar' },
  { key: 'agenda_tomorrow', label: 'What\'s on tomorrow', group: 'Everyday', phrase: 'what\'s on tomorrow?', does: 'Tomorrow\'s calendar.', needs: 'A calendar' },
  { key: 'briefing', label: 'The day ahead', group: 'Everyday', phrase: 'brief me', does: 'Weather, calendar and reminders in one go.' },
  { key: 'missed', label: 'What did I miss?', group: 'Everyday', phrase: 'what did I miss?', does: 'What it held back while it was quiet.' },
  { key: 'remind_list', label: 'My reminders', group: 'Everyday', phrase: 'what are my reminders?', does: 'Reads out what is waiting.' },
  { key: 'shopping', label: 'The shopping list', group: 'Everyday', phrase: 'what\'s on the shopping list?', does: 'Reads it out.' },
  { key: 'water', label: 'I drank some water', group: 'Everyday', phrase: 'I drank a glass of water', does: 'Counts a glass and shows how many today.' },

  { key: 'timer_5', label: '5 minute timer', group: 'Timers & focus', phrase: 'set a timer for 5 minutes', does: 'Starts it (or starts it over).' },
  { key: 'timer_25', label: '25 minute timer', group: 'Timers & focus', phrase: 'set a timer for 25 minutes', does: 'Starts it (or starts it over).' },
  { key: 'timer_left', label: 'How long is left?', group: 'Timers & focus', phrase: 'how long is left?', does: 'What is left on the timer or the focus session.' },
  { key: 'stopwatch', label: 'Stopwatch on/off', group: 'Timers & focus', phrase: 'start the stopwatch', off: 'stop the stopwatch', does: 'One press starts it, the next stops it and says the time.' },
  { key: 'focus', label: 'Focus session on/off', group: 'Timers & focus', phrase: 'start a focus session', off: 'stop the focus session', does: 'Do not disturb with a countdown on its chest. Press again to end it early.' },
  { key: 'breathe', label: 'Breathe with me', group: 'Timers & focus', phrase: 'breathe with me', does: 'A minute of slow breathing.' },
  { key: 'stretch', label: 'A guided stretch', group: 'Timers & focus', phrase: 'let\'s stretch', does: 'About a minute, with its arms showing the moves.' },

  { key: 'mute', label: 'Mute on/off', group: 'Sound & light', robot: true, does: 'Silent until you press it again.' },
  { key: 'louder', label: 'Louder', group: 'Sound & light', robot: true, does: 'Ten steps up, shown as a ring on its face.' },
  { key: 'quieter', label: 'Quieter', group: 'Sound & light', robot: true, does: 'Ten steps down, shown as a ring on its face.' },
  { key: 'dnd', label: 'Do not disturb on/off', group: 'Sound & light', phrase: 'do not disturb', off: 'back to normal', does: 'Holds everything back except your own timers and alarms.' },
  { key: 'lamp', label: 'Lamp on/off', group: 'Sound & light', phrase: 'lamp on', off: 'lamp off', does: 'Its whole chest lights up.' },

  { key: 'music', label: 'Music on/off', group: 'Music', phrase: 'play music', off: 'stop the music', does: 'Starts your music; the next press stops it.', needs: 'Something to play, on Music' },
  { key: 'music_next', label: 'Next song', group: 'Music', phrase: 'next song', does: 'The next song, or the next radio station.' },
  { key: 'music_what', label: 'What\'s playing?', group: 'Music', phrase: 'what\'s playing?', does: 'The song and who it is by.' },

  { key: 'joke', label: 'Tell a joke', group: 'Fun', phrase: 'tell me a joke', does: 'One from its personality.' },
  { key: 'fact', label: 'Tell a fact', group: 'Fun', phrase: 'tell me a fact', does: 'Something small to know.' },
  { key: 'compliment', label: 'Say something nice', group: 'Fun', phrase: 'say something nice', does: 'A compliment, in character.' },
  { key: 'story', label: 'Tell a story', group: 'Fun', phrase: 'tell me a story', does: 'A short story, acted out.' },
  { key: 'riddle', label: 'Ask a riddle', group: 'Fun', phrase: 'tell me a riddle', does: 'It asks, then listens for your guess.' },
  { key: 'quiz', label: 'Quiz me', group: 'Fun', phrase: 'quiz me', does: 'A round of questions.' },
  { key: 'coin', label: 'Flip a coin', group: 'Fun', phrase: 'flip a coin', does: 'Heads or tails.' },
  { key: 'dice', label: 'Roll a dice', group: 'Fun', phrase: 'roll a dice', does: 'One to six.' },
  { key: 'dance', label: 'Dance', group: 'Fun', phrase: 'dance', does: 'Shows its moves.' },
  { key: 'show_off', label: 'Do your show', group: 'Fun', phrase: 'do your show', does: 'About a minute of everything it can do.' },

  { key: 'look_wear', label: 'Next look', group: 'The robot', phrase: 'change your look', does: 'Puts on the next look you saved: face, chest and clock at once.', needs: 'Looks saved on Face & chest' },
  { key: 'picture_show', label: 'Show the picture', group: 'The robot', phrase: 'show the logo', does: 'Your logo or photo on its face for half a minute.', needs: 'A picture added on Face & chest' },
  { key: 'speedtest', label: 'Internet speed test', group: 'The robot', phrase: 'run a speed test', does: 'A dial on its face follows the measurement.', needs: 'Speed tests switched on, on the home page' },
  { key: 'guard', label: 'Guard my desk on/off', group: 'The robot', phrase: 'guard my desk', off: 'stand down', does: 'Speaks up when somebody comes near.', needs: 'A presence sensor' },
  { key: 'health', label: 'How are you doing?', group: 'The robot', phrase: 'run a check-up', does: 'Its Wi-Fi, memory and any trouble lately.' },
  { key: 'sleep', label: 'Sleep or wake up', group: 'The robot', robot: true, does: 'Dozes off, or wakes up if it was asleep.' },
]
export const buttonAction = (key: string): ButtonAction | undefined => buttonActions.find((a) => a.key === key)

/** One press: an action from the list, 'none', 'say' (a sentence of your own, in `text`) or 'own:<id>' (a command from Things to say). */
const slot = z.object({
  do: z.string().max(40).refine((k) => k === 'none' || k === 'say' || /^own:[a-z0-9]{1,16}$/.test(k) || Boolean(buttonAction(k)), 'Not something a button can do'),
  text: z.string().trim().max(200).default(''),
})
export type ButtonSlot = z.infer<typeof slot>
const oneButton = z.object({ tap: slot, double: slot, triple: slot, hold: slot })

export const buttonSettings = z.object({
  left: oneButton,
  center: oneButton,
  right: oneButton,
  /** How long it waits for another tap before it settles on the taps so far, in milliseconds. */
  gapMs: z.number().int().min(200).max(800),
  /** How long a press has to last to be "press and hold". */
  holdMs: z.number().int().min(400).max(2000),
})
export type ButtonSettings = z.infer<typeof buttonSettings>

const d = (key: string): ButtonSlot => ({ do: key, text: '' })
/**
 * The right button talks: a tap for one question, a double tap for a conversation. It has no triple
 * tap on purpose. The first tap already listens, and a second one right after it only tells the
 * robot to keep listening after its answer, so a single tap never waits (see `tapWaits`).
 */
export const defaultButtons: ButtonSettings = {
  left: { tap: d('weather'), double: d('time'), triple: d('speedtest'), hold: d('briefing') },
  center: { tap: d('next_event'), double: d('agenda_today'), triple: d('joke'), hold: d('focus') },
  right: { tap: d('talk'), double: d('converse'), triple: d('none'), hold: d('mute') },
  gapMs: 350,
  holdMs: 700,
}

/** Whether a slot does anything ("say" with no words doesn't). */
export const slotUsed = (s: ButtonSlot): boolean => s.do !== 'none' && (s.do !== 'say' || Boolean(s.text))

/**
 * Whether a tap on this button has to wait to see if another one follows. Talking is the exception:
 * the robot listens at the first tap, and a second one turns that same question into a conversation.
 */
export const tapWaits = (b: Record<PressKey, ButtonSlot>): boolean => slotUsed(b.triple) || (slotUsed(b.double) && !(b.tap.do === 'talk' && b.double.do === 'converse'))

/** What a robot is told: per button, the presses in use, each with what to do itself or 'ask' (the server). */
export type RobotButtons = Record<ButtonKey, Partial<Record<PressKey, string>>> & { gap: number; hold: number }
export function robotButtons(b: ButtonSettings, converses = true): RobotButtons {
  // (A robot from before conversations would only make its single tap wait for a second one.)
  const one = (key: ButtonKey) => Object.fromEntries(pressKeys.filter((p) => slotUsed(b[key][p]) && (converses || b[key][p].do !== 'converse')).map((p) => [p, buttonAction(b[key][p].do)?.robot ? b[key][p].do : 'ask']))
  return { left: one('left'), center: one('center'), right: one('right'), gap: b.gapMs, hold: b.holdMs }
}

/** What a slot is called on a page. `own` are the commands from Things to say. */
export function slotLabel(s: ButtonSlot, own: { id: string; phrases: string[] }[] = []): string {
  if (!slotUsed(s)) return 'Nothing'
  if (s.do === 'say') return `"${s.text}"`
  if (s.do.startsWith('own:')) return own.find((c) => `own:${c.id}` === s.do)?.phrases[0] ?? 'A command that is gone'
  return buttonAction(s.do)!.label
}

/** A button at rest is low (a TTP223 as it is sold) or high (its AHLB pad bridged, or a plain button to GND). */
export const restsHighByDefault = (pins: Record<string, number>): ButtonKey[] => buttonKeys.filter((k) => pins[`btn_${k}`] === 0)

/**
 * Why these button pins can't work, or null. On an ESP32-S3 IO0 is read at power-on: low means
 * "wait for new firmware over USB", so a button that rests low there would keep the robot from starting.
 */
export function buttonPinTrouble(family: 'rp2' | 'esp32s3', pins: Partial<Record<ButtonKey, number>>, high: ButtonKey[]): string | null {
  if (family !== 'esp32s3') return null
  const bad = buttonKeys.find((k) => pins[k] === 0 && !high.includes(k))
  return bad ? `The ${bad} button is on IO0, which has to rest high: with a low IO0 at power-on the board waits for new firmware instead of starting. Set that TTP223 to active low (bridge the solder pad for AHLB, usually marked A) and switch on "rests high" for it.` : null
}
