// Which settings belong to one robot, and which the whole house shares.
//
// Nearly everything about how a robot looks, sounds and behaves is its own: its face, voice, wake
// word, buttons, personality. What stays shared is what is about you or your home rather than about
// a robot (your calendar, your Spotify, your AI keys, the time zone), and libraries every robot can
// pick from (chest drawings, your own commands).
//
// On the server a robot's own values are kept beside the "starting point": the settings a robot has
// until something is changed for it. The types here keep the two apart, so code that reads a face or
// a voice without saying whose does not compile.
import type { Settings, SettingsSection } from './settings'
import { settingsSchema } from './settings'

/** The keys of each section that are a robot's own. A section that is not here is shared entirely. */
export const robotKeys = {
  face: ['theme', 'eyeColor', 'backgroundColor', 'idleExpression', 'blinkEverySeconds', 'lookAround', 'steadyEyes', 'eyeSize', 'eyeSpacing', 'eyeRoundness', 'thinkingStyle', 'neuralColor', 'accentColor', 'shell', 'brightness', 'sleepAfterMinutes', 'talkingMouth', 'lipSyncMs', 'seasonal', 'followsDay', 'nowPlaying', 'nowPlayingAll', 'ticker', 'sketches'],
  // (Drawings of your own are a library: draw one once, use it on any robot.)
  chest: ['driver', 'brightness', 'idleAnimation', 'weatherTemp', 'rotate', 'mirror', 'serpentine', 'colors'],
  // (One Whisper model listens for every robot: each one takes a good part of the server's memory. How a name is said is the same whoever says it.)
  voice: ['language', 'ttsVoice', 'speaker', 'speed', 'volume', 'recordSeconds', 'listenSeconds', 'pauseSeconds', 'micShift', 'tones', 'effects', 'personalityVoice', 'personalityEffects'],
  // (The keys and your own name are shared.)
  ai: ['provider', 'anthropicModel', 'openaiModel', 'localModel', 'robotName', 'callByName', 'personality', 'persona', 'rememberTurns', 'useWeather', 'useCalendar'],
  chat: ['replyLength', 'sentenceBySentence', 'listenAfterQuestion', 'answerSeconds', 'askBack', 'webSearch', 'onScreen'],
  motion: ['gestureWithMood', 'talkWithArms', 'armRest', 'armUp'],
  wake: ['enabled', 'engine', 'model', 'phrase', 'sensitivity', 'chime', 'followUp', 'maxCommandSeconds'],
  // (The time zone is where you live.)
  clock: ['enabled', 'face', 'own', 'afterMinutes', 'hour24', 'showSeconds', 'showDate', 'matchFace', 'whileAsleep', 'wakeOnTouch', 'wakeOnVoice', 'wakeOnCommand'],
  startup: ['enabled', 'chime'],
  // (The looks themselves are a library; when to change into one is the robot's.)
  looks: ['plan'],
  sound: ['mode', 'muted', 'modeUntil', 'softVolume', 'alertChime', 'alarmTune', 'scrollText', 'repeatUrgent', 'catchUp', 'kinds', 'quietEnabled', 'quietFrom', 'quietTo', 'quietMode', 'quietDim', 'quietBrightness'],
  // (What it shows for a timer or an alarm is the robot's; what you want to hear about is yours.)
  day: ['timerOnChest', 'wakeLight', 'wakeLightMinutes'],
  // (Your birthday is the same for all of them.)
  quirks: ['enabled', 'liveliness', 'chattiness', 'on', 'hourly', 'breaks', 'breakEveryMinutes', 'water', 'waterEveryMinutes', 'workFrom', 'workTo', 'workWeekdaysOnly', 'bedtime', 'bedtimeAt'],
  presence: ['enabled', 'awayMinutes', 'wake', 'greet', 'greetAfterMinutes', 'quietWhenAway', 'missed'],
  buttons: ['left', 'center', 'right', 'gapMs', 'holdMs'],
} as const satisfies { [S in SettingsSection]?: readonly (keyof Settings[S])[] }

export type RobotSection = keyof typeof robotKeys
export const robotSections = Object.keys(robotKeys) as RobotSection[]
type KeysOf<S extends RobotSection> = (typeof robotKeys)[S][number]

/** What the house shares: the settings without the parts that are a robot's own. */
export type HouseSettings = { [S in SettingsSection]: S extends RobotSection ? Omit<Settings[S], KeysOf<S>> : Settings[S] }

/** One robot's own values, for as far as they were ever set for it. */
export type RobotSettings = { [S in RobotSection]?: Partial<Settings[S]> }

export const isRobotSection = (section: string): section is RobotSection => section in robotKeys
export const isRobotKey = (section: string, key: string): boolean => isRobotSection(section) && (robotKeys[section] as readonly string[]).includes(key)

/** Splits a change to a section into the robot's part and the house's part. */
export function splitPatch(section: SettingsSection, patch: Record<string, unknown>): { own: Record<string, unknown>; shared: Record<string, unknown> } {
  const own: Record<string, unknown> = {}
  const shared: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(patch)) (isRobotKey(section, key) ? own : shared)[key] = value
  return { own, shared }
}

/** A section without the parts that are a robot's own: all that a page about shared things may keep and save. */
export const sharedOnly = <S extends RobotSection>(section: S, value: Settings[S]) => splitPatch(section, value as Record<string, unknown>).shared as HouseSettings[S]

/** The starting point with a robot's own values on top: everything there is to know about that robot. */
export function withRobot<T extends Settings>(base: T, own: RobotSettings | null | undefined): T {
  if (!own) return base
  const out = { ...base } as Record<string, unknown>
  for (const section of robotSections) {
    const values = own[section] as Record<string, unknown> | undefined
    if (!values) continue
    const known = Object.fromEntries(Object.entries(values).filter(([key]) => isRobotKey(section, key)))
    if (!Object.keys(known).length) continue
    let merged = { ...(base[section] as Record<string, unknown>), ...known }
    // A value this version no longer takes (a face theme that was removed) falls back by itself, not with its neighbours.
    const schema = settingsSchema.shape[section]
    if (!schema.safeParse(merged).success) {
      merged = { ...(base[section] as Record<string, unknown>) }
      for (const [key, value] of Object.entries(known)) if (schema.safeParse({ ...merged, [key]: value }).success) merged[key] = value
    }
    out[section] = merged
  }
  return out as T
}
