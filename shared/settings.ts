import { z } from 'zod'
import { spokenWordsSchema } from './pronounce'
import { chestKeyPattern } from './chest'
import type { FaceLook } from './face'
import { expressionKeys, eyeTuning, faceTheme, faceThemeKeys } from './face'
import { seasonalChoices } from './seasons'
import { shellKeys } from './shell'
import { clockDials, clockFaceKeys, clockHands, clockNumbers, clockSeconds, clockSlots, clockWords, defaultDesign, keysOf, validTimeZone } from './clock'
import { chimeKeys } from './startup'
import { defaultTones, toneSetKeys } from './tones'
import { nowPlayingKeys } from './playing'
import { tickerModeKeys } from './ticker'
import { looksSettings } from './looks'
import { buttonSettings, defaultButtons } from './buttons'
import { effectsSchema, defaultEffects } from './effects'
import { MAX_STEPS, stepSchema, webAddress } from './steps'

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'A colour like #93e3fb')

export const faceSettings = z.object({
  /** The face theme: how the eyes are drawn (see shared/face.ts). */
  theme: z.enum(faceThemeKeys),
  eyeColor: color,
  backgroundColor: color,
  idleExpression: z.enum(expressionKeys),
  blinkEverySeconds: z.number().min(0).max(30),
  lookAround: z.boolean(),
  /** Steady eyes: they keep their exact shape, for a plainer, more robotic look (no leaning, no breathing). */
  steadyEyes: z.boolean(),
  /** Fine-tuning on top of any theme (shared/face.ts: eyeTuning). Null roundness: as the theme draws them. */
  eyeSize: z.number().int().min(eyeTuning.size.min).max(eyeTuning.size.max),
  eyeSpacing: z.number().int().min(eyeTuning.spacing.min).max(eyeTuning.spacing.max),
  eyeRoundness: z.number().int().min(0).max(100).nullable(),
  /** "neural": a little neural network lights up on the face while the AI works; "face": the thinking face. */
  thinkingStyle: z.enum(['neural', 'face']),
  neuralColor: color,
  /** Cheeks, hearts and sparkles. */
  accentColor: color,
  /** The body colour the portal draws the robot in (only the pictures; see shared/shell.ts). */
  shell: z.enum(shellKeys),
  brightness: z.number().min(5).max(100),
  sleepAfterMinutes: z.number().min(0).max(240),
  /** A mouth that opens and closes with its voice, also on faces that have none at rest. */
  talkingMouth: z.boolean(),
  /** The mouth is in step with what the speaker has in store, which comes out a moment later: this many milliseconds. */
  lipSyncMs: z.number().int().min(0).max(800),
  /** Seasonal looks (shared/seasons.ts): 'auto' follows the calendar, 'off' never, or one look all the time. */
  seasonal: z.enum(seasonalChoices),
  /** The day may change how it looks: its mood on its face, the weather or a cake on its chest, a party face, the time of year. Off: it wears what was chosen, always. */
  followsDay: z.boolean(),
  /** What is playing, on its face (shared/playing.ts): never, when a song starts, or all the time. */
  nowPlaying: z.enum(nowPlayingKeys),
  /** Also for what Spotify plays that nobody asked this robot for. */
  nowPlayingAll: z.boolean(),
  /** The stopwatch, timers, focus sessions, counting and breathing, on its face (shared/ticker.ts). */
  ticker: z.enum(tickerModeKeys),
  /** Small drawings that go with an answer: a die, a coin, the moon (shared/sketch.ts). */
  sketches: z.boolean(),
})

const chestKey = z.string().regex(chestKeyPattern, 'Not an animation name')

export const customChestSchema = z.object({
  key: z.string().regex(/^custom-[a-z0-9]{1,24}$/),
  label: z.string().trim().min(1).max(24),
  color,
  frameMs: z.number().int().min(50).max(3000),
  frames: z.array(z.array(z.string().regex(/^[.#]{8}$/)).length(8)).min(1).max(24),
})

export const chestSettings = z.object({
  driver: z.enum(['max7219', 'ws2812']),
  brightness: z.number().min(1).max(100),
  idleAnimation: chestKey,
  /** "Current weather" on the chest: the temperature after the icon. */
  weatherTemp: z.boolean(),
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  mirror: z.boolean(),
  /** WS2812 panels are often wired in a zig-zag. */
  serpentine: z.boolean(),
  colors: z.record(z.string(), color),
  /** Animations drawn in the portal's chest editor. */
  custom: z.array(customChestSchema).max(16),
})

export const voiceSettings = z.object({
  sttModel: z.enum(['tiny', 'base', 'small', 'medium', 'large-v3', 'distil-large-v3', 'base.en', 'small.en']),
  /** "auto" lets Whisper work out the language. */
  language: z.string().min(2).max(8),
  ttsVoice: z.string().min(1),
  speaker: z.number().int().min(0),
  /** Piper's length scale: above 1 is slower, below 1 faster. */
  speed: z.number().min(0.5).max(2),
  volume: z.number().min(0).max(100),
  /** From before 0.17: the fixed length of a recording. Still sent to robots on older firmware. */
  recordSeconds: z.number().min(2).max(10),
  /** The longest it listens after the talk button or the wake word. Silence ends it long before. */
  listenSeconds: z.number().min(10).max(120),
  /** How long a silence must last before the robot takes it that the speaker has finished. */
  pauseSeconds: z.number().min(0.6).max(3),
  /** How loud the robot takes its microphone (shared/miclevel.ts; lower is louder). Null: as its own config.py says. */
  micShift: z.number().int().min(9).max(18).nullable(),
  /** The little sounds for "I'm listening", "I heard you" and "I heard nothing" (shared/tones.ts). */
  tones: z.object({ set: z.enum(toneSetKeys), start: z.boolean(), heard: z.boolean(), nothing: z.boolean(), volume: z.number().min(10).max(100) }),
  /** Robot effects on top of the Piper voice: pitch, metallic ring, chirps (shared/effects.ts). */
  effects: effectsSchema,
  /** A personality can bring a voice of its own (Grumble sounds like Grumble). Off: always the voice chosen here. */
  personalityVoice: z.boolean(),
  /** The same for the robot effects a personality brings. */
  personalityEffects: z.boolean(),
  /** Words to say differently from how they are written, for every robot (shared/pronounce.ts). */
  words: spokenWordsSchema,
})

export const aiSettings = z.object({
  /** "local": an AI that runs on a computer of your own (Ollama, LM Studio and the like). */
  provider: z.enum(['anthropic', 'openai', 'local', 'none']),
  anthropicModel: z.string(),
  openaiModel: z.string(),
  localModel: z.string().max(200),
  /** Where your own AI answers, like http://192.168.1.20:11434. */
  localUrl: z.string().max(300),
  /** Write-only: the API returns whether one is saved, never the key. */
  anthropicKey: z.string(),
  openaiKey: z.string(),
  /** Only for a server of your own that asks for one; most don't. */
  localKey: z.string(),
  robotName: z.string().min(1).max(40),
  /** The personality file (personalities/*.md). */
  personality: z.string().max(40),
  /** Extra notes added to every personality: about the owner, the home, house rules of your own. */
  persona: z.string().max(4000),
  ownerName: z.string().max(60),
  /** Off for a robot in a shared room: it doesn't take whoever is talking for its owner. */
  callByName: z.boolean(),
  rememberTurns: z.number().int().min(0).max(40),
  useWeather: z.boolean(),
  useCalendar: z.boolean(),
})

export const weatherSettings = z.object({
  enabled: z.boolean(),
  place: z.string(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  units: z.enum(['metric', 'imperial']),
})

export const calendarSettings = z.object({
  enabled: z.boolean(),
  feeds: z.array(z.object({ name: z.string(), url: z.string().url().regex(/^(https?|webcal):\/\//i, 'A calendar link starts with https://, http:// or webcal://') })),
  lookAheadDays: z.number().int().min(1).max(30),
})

export const wakeSettings = z.object({
  /** Robots stream their microphone to the server, which listens for the wake word. */
  enabled: z.boolean(),
  /** "openwakeword": a small trained model per word (fast, light). "whisper": any typed phrase, matched by Whisper. */
  engine: z.enum(['openwakeword', 'whisper']),
  /** A built-in openWakeWord model ("hey_jarvis") or an uploaded one ("custom:hey_pico.onnx"). */
  model: z.string().min(1).max(80),
  /** The phrase for the Whisper engine. */
  phrase: z.string().min(2).max(40),
  /** 0.1 (hard to wake, few false alarms) to 0.9 (wakes easily, more false alarms). */
  sensitivity: z.number().min(0.1).max(0.9),
  /** The listening tone (voice.tones) also when it hears the wake word. Older firmware plays a beep of its own. */
  chime: z.boolean(),
  /** After answering, keep listening a few seconds for a follow-up without the wake word. */
  followUp: z.boolean(),
  /** Longest command after the wake word, in seconds. */
  maxCommandSeconds: z.number().min(3).max(15),
})

/** A clock face of your own (shared/clock.ts: ClockDesign). */
export const clockDesignSchema = z.object({
  dial: z.enum(keysOf(clockDials)),
  hands: z.enum(keysOf(clockHands)),
  numbers: z.enum(keysOf(clockNumbers)),
  seconds: z.enum(keysOf(clockSeconds)),
  above: z.enum(keysOf(clockSlots)),
  below: z.enum(keysOf(clockSlots)),
  words: z.string().max(40).transform(clockWords),
  colors: z.object({ bg: color, fg: color, accent: color }),
})

export const clockSettings = z.object({
  /** Show a clock face instead of the eyes when nobody has been around for a while. */
  enabled: z.boolean(),
  face: z.enum(clockFaceKeys),
  /** What the face "Your own" is made of. */
  own: clockDesignSchema,
  /** Minutes without anyone touching or talking to it before the clock comes up. */
  afterMinutes: z.number().int().min(1).max(120),
  hour24: z.boolean(),
  showSeconds: z.boolean(),
  showDate: z.boolean(),
  /** Draw the clock in the face's colours instead of the clock's own. */
  matchFace: z.boolean(),
  /** Once it dozes off (face settings): the resting face dimmed (clock or weather), or the sleepy face. */
  whileAsleep: z.enum(['clock', 'sleepy']),
  /** What brings the eyes back. Anything else is still answered, then it rests again. */
  wakeOnTouch: z.boolean(),
  wakeOnVoice: z.boolean(),
  wakeOnCommand: z.boolean(),
  /** IANA time zone for clocks and spoken times; '' is the server's own. */
  timeZone: z
    .string()
    .max(64)
    .refine((tz) => tz === '' || validTimeZone(tz) !== undefined, 'Not a time zone this server knows'),
})

export const startupSettings = z.object({
  /** The little show on power-on: a spark, a ring of light, the eyes opening (shared/startup.ts). */
  enabled: z.boolean(),
  /** Which chime it plays with it, or 'off' for a quiet start. */
  chime: z.enum(chimeKeys),
})

export const motionSettings = z.object({
  /** Gestures that go with each mood, when the robot has servos. */
  gestureWithMood: z.boolean(),
  /** Small arm movements on the words it leans on while it talks. */
  talkWithArms: z.boolean(),
  armRest: z.number().min(0).max(180),
  armUp: z.number().min(0).max(180),
})

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time like 07:30')

/** How the robot gets your attention when it has something to say that you didn't ask for. */
export const soundModes = [
  { key: 'normal', label: 'Normal', blurb: 'A chime, then it says it out loud.' },
  { key: 'soft', label: 'Soft', blurb: 'Speaks quietly. Small things are only shown.' },
  { key: 'visual', label: 'Visual only', blurb: 'No sound at all: its face and chest tell you.' },
  { key: 'dnd', label: 'Do not disturb', blurb: 'Holds everything except your own timers and alarms, which only show.' },
] as const
export type SoundMode = (typeof soundModes)[number]['key']
export const soundModeKeys = soundModes.map((m) => m.key) as [SoundMode, ...SoundMode[]]

/** Tunes for alarms and timers, made on the server (no sound files). */
export const alarmTunes = [
  { key: 'none', label: 'None: just its voice' },
  { key: 'beeps', label: 'Beeps: the classic alarm clock' },
  { key: 'rise', label: 'Rise: a gentle climb' },
  { key: 'bells', label: 'Bells: three soft chimes' },
  { key: 'cuckoo', label: 'Cuckoo' },
  { key: 'fanfare', label: 'Fanfare: ta-da!' },
] as const
export type AlarmTune = (typeof alarmTunes)[number]['key']
export const alarmTuneKeys = alarmTunes.map((t) => t.key) as [AlarmTune, ...AlarmTune[]]

/** The kinds of things it can tell you about by itself. Urgent ones are the ones you asked for by a set time. */
export const alertKinds = [
  { key: 'timer', label: 'Timers', priority: 'urgent', blurb: 'A timer you set runs out.' },
  { key: 'alarm', label: 'Alarms', priority: 'urgent', blurb: 'An alarm you set goes off.' },
  { key: 'reminder', label: 'Reminders', priority: 'normal', blurb: '"Remind me to…" comes due.' },
  { key: 'calendar', label: 'Calendar', priority: 'normal', blurb: 'A meeting is about to start.' },
  { key: 'briefing', label: 'Morning briefing', priority: 'normal', blurb: 'The day ahead: weather, calendar, reminders.' },
  { key: 'routine', label: 'Your own commands', priority: 'normal', blurb: 'One you gave a time ("good night" at half past ten) has its say.' },
  { key: 'message', label: 'Other systems', priority: 'normal', blurb: 'Home Assistant, a script or anything else that sends it a message.' },
  { key: 'weather', label: 'Weather', priority: 'low', blurb: 'Rain on the way, strong wind, a high UV index, a hot or a freezing day.' },
  { key: 'wellbeing', label: 'Breaks and water', priority: 'low', blurb: 'Time to stretch or have a drink.' },
  { key: 'chime', label: 'Hourly chime', priority: 'low', blurb: 'A little something on the hour.' },
  { key: 'chatter', label: 'Chatter', priority: 'low', blurb: 'Greetings, musings and other things it says unasked.' },
] as const
export type AlertKind = (typeof alertKinds)[number]['key']
export type AlertPriority = 'urgent' | 'normal' | 'low'
export const alertKindKeys = alertKinds.map((k) => k.key) as [AlertKind, ...AlertKind[]]
/** For one kind: follow the mode ("auto"), or always this. */
export const deliveryChoices = ['auto', 'speak', 'soft', 'visual', 'off'] as const
export type DeliveryChoice = (typeof deliveryChoices)[number]
export type Delivery = 'speak' | 'soft' | 'visual' | 'hold' | 'drop'

export const soundSettings = z.object({
  mode: z.enum(soundModeKeys),
  /** Not a sound out of it, not even answers: they show on its face and in the portal. */
  muted: z.boolean(),
  /** When set (an ISO time), the mode goes back to normal then: "do not disturb for an hour". */
  modeUntil: z.string().max(40),
  /** How loud "soft" is, as a share of the normal volume. */
  softVolume: z.number().min(10).max(100),
  /** The little sound before it speaks unasked. */
  alertChime: z.enum(['ding', 'soft', 'off']),
  /** The tune in front of an alarm or a timer going off. */
  alarmTune: z.enum(alarmTuneKeys),
  /** Visual alerts scroll their words across the chest. */
  scrollText: z.boolean(),
  /** Timers and alarms go off again every half minute until you tap it, talk to it or press Stop. */
  repeatUrgent: z.number().int().min(0).max(5),
  /** When do-not-disturb ends, tell what was held back. */
  catchUp: z.boolean(),
  kinds: z.record(z.string(), z.enum(deliveryChoices)),
  /** Night mode: a quieter mode and a dimmer screen between two times, every day. */
  quietEnabled: z.boolean(),
  quietFrom: hhmm,
  quietTo: hhmm,
  quietMode: z.enum(['soft', 'visual', 'dnd']),
  quietDim: z.boolean(),
  /** Screen and chest brightness at night, as a share of the usual. */
  quietBrightness: z.number().min(5).max(100),
})

/** Music: Spotify on your own speakers, and radio or your own files on the robot's little speaker. */
export const musicSettings = z.object({
  /** The Client ID of the app you made at developer.spotify.com (it is not a secret). */
  spotifyClientId: z.string().max(64),
  /** The Spotify device to play on, by name. Empty: whichever is active, else the first one found. */
  spotifyDevice: z.string().max(80),
  /** Internet radio stations the robot can play itself. */
  stations: z.array(z.object({ name: z.string().min(1).max(40), url: z.string().url().max(300).regex(/^https?:\/\//i, 'A station\'s address starts with http:// or https://') })).max(30),
  /** A folder of your own music on the server. Empty: the "music" folder in the server's data folder. */
  folder: z.string().max(300),
  /** What plain "play music" starts. auto: Spotify when connected, else your folder, else the radio. */
  source: z.enum(['auto', 'spotify', 'folder', 'radio']),
  /** What an alarm starts once it has said good morning: nothing, "liked", "folder", "radio:<name>" or "playlist:<name>". */
  alarm: z.string().max(100),
  /** How loud Spotify starts for an alarm (0: leave it as it is). */
  alarmVolume: z.number().min(0).max(100),
})

/** Reminders, timers and the day ahead. */
/** What a briefing can be made of. */
export const briefingKinds = [
  { key: 'weather', label: 'Weather', blurb: 'Now, and what today will be' },
  { key: 'dates', label: 'Dates from its memory', blurb: 'Birthdays, anniversaries and plans' },
  { key: 'countdown', label: 'Your countdown', blurb: 'The day you pinned' },
  { key: 'calendar', label: 'Calendar', blurb: 'What is on today' },
  { key: 'reminders', label: 'Reminders', blurb: 'What goes off today' },
  { key: 'habits', label: 'Habits', blurb: 'The ones for today' },
  { key: 'todo', label: 'To-do list', blurb: 'What is still open' },
  { key: 'news', label: 'Headlines', blurb: 'From the sites you picked' },
] as const
export type BriefingKey = (typeof briefingKinds)[number]['key']
export interface BriefingPart { key: BriefingKey; on: boolean }
const briefingKeys = briefingKinds.map((k) => k.key) as [BriefingKey, ...BriefingKey[]]
/** Every part once: one a later version adds goes at the end, switched off. */
export function fullBriefing(parts: BriefingPart[]): BriefingPart[] {
  const once = parts.filter((p, i) => parts.findIndex((q) => q.key === p.key) === i)
  return [...once, ...briefingKeys.filter((key) => !once.some((p) => p.key === key)).map((key) => ({ key, on: false }))]
}
const briefingParts = z.array(z.object({ key: z.enum(briefingKeys), on: z.boolean() })).max(20).transform(fullBriefing)
/** What is in the briefing on a day of the week (0 is Sunday), in order. */
export const briefingFor = (day: Pick<Settings['day'], 'briefingWeekdays' | 'briefingWeekends' | 'briefingSameAllWeek'>, weekday: number): BriefingKey[] =>
  (day.briefingSameAllWeek || (weekday > 0 && weekday < 6) ? day.briefingWeekdays : day.briefingWeekends).filter((p) => p.on).map((p) => p.key)
const usualBriefing: BriefingPart[] = briefingKeys.map((key) => ({ key, on: key !== 'news' && key !== 'todo' }))

/** What also goes to your phone. The phones themselves are not settings: see server/utils/phone.ts. */
export const phoneSettings = z.object({
  /** Only while no presence sensor sees anyone at home, or always. */
  when: z.enum(['out', 'always']),
  kinds: z.array(z.enum(alertKindKeys)).max(alertKinds.length),
})

export const daySettings = z.object({
  /** Say when a calendar event is about to start, this many minutes ahead. */
  meetingAlerts: z.boolean(),
  meetingLeadMinutes: z.number().int().min(0).max(60),
  /** The day ahead, once a day: with the first hello of the morning, or at a set time. */
  briefing: z.enum(['off', 'hello', 'time']),
  briefingTime: hhmm,
  /** What is in it and in which order; on weekends too, unless those have their own. */
  briefingWeekdays: briefingParts,
  briefingWeekends: briefingParts,
  briefingSameAllWeek: z.boolean(),
  /** The sites headlines come from: the addresses of their news feeds. */
  newsFeeds: z.array(z.object({ name: z.string().trim().min(1).max(60), url: z.string().url().max(500).regex(/^https?:\/\//i, 'A news address starts with https:// or http://') })).max(8),
  newsCount: z.number().int().min(1).max(8),
  /** Reminders and meetings go off on the robot that sees you, when one does. */
  followMe: z.boolean(),
  /** When it brings up a date from its memory: a week before, the day before, on the day. */
  dateWeekBefore: z.boolean(),
  dateDayBefore: z.boolean(),
  dateOnDay: z.boolean(),
  /** A heads-up when rain is on the way or the day will be very hot or cold. */
  rainAlerts: z.boolean(),
  temperatureAlerts: z.boolean(),
  /** Gusts strong enough to move things about, and a high UV index (from the one chosen). */
  windAlerts: z.boolean(),
  uvAlerts: z.boolean(),
  uvFrom: z.number().int().min(3).max(11),
  /** The minutes left on a running timer, on the chest. */
  timerOnChest: z.boolean(),
  snoozeMinutes: z.number().int().min(1).max(60),
  /** A slow sunrise on its face and chest in the minutes before an alarm. */
  wakeLight: z.boolean(),
  wakeLightMinutes: z.number().int().min(2).max(30),
  focusMinutes: z.number().int().min(5).max(120),
  breakMinutes: z.number().int().min(1).max(60),
  /** How many focus sessions "a pomodoro" is: each is followed by a break, and the next starts by itself. */
  focusRounds: z.number().int().min(1).max(8),
  /** When a break starts, it suggests something to do with it (stretch, water, look out of the window). */
  breakIdeas: z.boolean(),
  /** Where "add it to my calendar" puts things: the robot's own calendar, or a CalDAV calendar. */
  newEvents: z.enum(['local', 'caldav']),
  /** A CalDAV calendar collection (Nextcloud, iCloud, Fastmail): events are written there. */
  caldavUrl: z.string().max(400),
  caldavUser: z.string().max(120),
  caldavPassword: z.string().max(200),
})

/** The little things it does by itself. Every one can be turned down or off. */
export const quirkList = [
  { key: 'fidgets', label: 'Fidgets', emoji: '👀', blurb: 'Glances about, winks, daydreams and gets curious while it sits there.' },
  { key: 'doodles', label: 'Chest doodles', emoji: '✨', blurb: 'Now and then a sparkle or a little animation on its chest.' },
  { key: 'greetings', label: 'Greetings', emoji: '👋', blurb: 'Perks up at the first hello of the day and when you come back after a long while.' },
  { key: 'timeMoods', label: 'Time-of-day moods', emoji: '🥱', blurb: 'Yawns late at night, is slow before nine, lively mid-morning.' },
  { key: 'weatherMoods', label: 'Weather moods', emoji: '🌦️', blurb: 'Enjoys the rain, wilts in the heat, shivers when it\'s freezing.' },
  { key: 'celebrations', label: 'Celebrations', emoji: '🎉', blurb: 'Fridays, your birthday, its own birthday, New Year and a few more.' },
  { key: 'musings', label: 'Musings', emoji: '💭', blurb: 'Says a small thought out loud once in a while (follows Chattiness).' },
  { key: 'petting', label: 'Likes a pat', emoji: '🤗', blurb: 'Taps on its head make it happy. Too many make it dizzy.' },
  { key: 'lonely', label: 'Misses you', emoji: '🥺', blurb: 'Gets a bit bored and glum when nobody has said anything for hours.' },
  { key: 'peek', label: 'Peekaboo', emoji: '🫣', blurb: 'While the clock is up, its eyes peek out from behind it for a moment.' },
  { key: 'moodFace', label: 'Wears its mood', emoji: '🎭', blurb: 'Its resting face follows its mood: sleepy at night, cross after an insult, glum when lonely.' },
  { key: 'dayChest', label: 'Chest follows the day', emoji: '🌅', blurb: 'With the heartbeat as its resting chest: the weather first thing in the morning, a cake on birthdays, Zzz late at night.' },
  { key: 'dressUp', label: 'Dresses up', emoji: '🎩', blurb: 'Wears the Sparkle face on birthdays and holidays.' },
] as const
export type QuirkKey = (typeof quirkList)[number]['key']
/** The ones that change how it looks at rest. They are set on Face & chest, and only count while `face.followsDay` is on. */
export const lookQuirks: readonly QuirkKey[] = ['moodFace', 'dayChest', 'dressUp']

export const quirkSettings = z.object({
  enabled: z.boolean(),
  /** 0 (a statue) to 100 (can't sit still): how often it does something by itself. */
  liveliness: z.number().min(0).max(100),
  /** 0 (never speaks unasked) to 100 (a chatterbox): how often a quirk comes with words. */
  chattiness: z.number().min(0).max(100),
  on: z.record(z.string(), z.boolean()),
  /** On the hour: nothing, a look at the clock, or saying the time. */
  hourly: z.enum(['off', 'visual', 'spoken']),
  /** "MM-DD", or '' for not telling. */
  ownerBirthday: z.string().regex(/^(|(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))$/, 'A date like 03-14'),
  /** Nudges while you work. */
  breaks: z.boolean(),
  breakEveryMinutes: z.number().int().min(15).max(180),
  water: z.boolean(),
  waterEveryMinutes: z.number().int().min(15).max(240),
  workFrom: hhmm,
  workTo: hhmm,
  workWeekdaysOnly: z.boolean(),
  /** Says good night and goes to sleep at this time. */
  bedtime: z.boolean(),
  bedtimeAt: hhmm,
})

/** A command of your own: what you say, what it answers, how it looks, and the steps it takes (shared/steps.ts). */
export const ownCommandSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{1,16}$/),
  phrases: z.array(z.string().trim().min(3).max(80)).min(1).max(6),
  reply: z.string().trim().max(300),
  expression: z.string().max(20),
  chest: z.string().regex(chestKeyPattern),
  gesture: z.string().max(20),
  /** From before there were steps: the one address it called. The portal turns it into a step when it is saved. */
  url: webAddress,
  method: z.enum(['GET', 'POST']),
  body: z.string().max(2000),
  /** Said when a web address can't be reached. */
  failed: z.string().trim().max(200),
  steps: z.array(stepSchema).max(MAX_STEPS).default([]),
  /** Also by itself, at this time on these days (0 is Sunday), on this robot ('': the first one). Empty: only when it is said. */
  at: z.union([z.literal(''), hhmm]).default(''),
  days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  robot: z.string().max(64).default(''),
})
export type OwnCommand = z.infer<typeof ownCommandSchema>
export const ownSettings = z.object({ commands: z.array(ownCommandSchema).max(40) })

/**
 * The voice shortlist: voices you starred to compare, and ones kept with their effects under a name.
 * With `effects` null it is just the voice, and leaves a robot's effects and speed alone.
 */
export const shortlistVoiceSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{1,16}$/),
  name: z.string().trim().min(1).max(60),
  voice: z.string().min(1).max(200),
  speaker: z.number().int().min(0),
  effects: effectsSchema.nullable(),
  speed: z.number().min(0.5).max(2).nullable(),
})
export type ShortlistVoice = z.infer<typeof shortlistVoiceSchema>
export const voicesSettings = z.object({ shortlist: z.array(shortlistVoiceSchema).max(40) })

/** What a presence sensor changes: it dozes off when nobody is there and perks up when someone walks in. */
export const presenceSettings = z.object({
  enabled: z.boolean(),
  /** Minutes with nobody there before it goes to sleep (0: it doesn't). */
  awayMinutes: z.number().int().min(0).max(240),
  /** Wakes up when someone comes back. */
  wake: z.boolean(),
  /** Says hello when you come back after a while. */
  greet: z.boolean(),
  greetAfterMinutes: z.number().int().min(5).max(720),
  /** Keeps fidgets and small talk for when somebody is there to see them. */
  quietWhenAway: z.boolean(),
  /** Tells you, when you come back, which reminders and timers went off while you were out. */
  missed: z.boolean(),
})

/** Looking after itself: updates, backups, and what it tells you about. */
export const systemSettings = z.object({
  /** Robots fetch a newer version by themselves, at night, when nobody is using them. */
  autoUpdate: z.boolean(),
  updateHour: z.number().int().min(0).max(23),
  /** A backup file a day in the data folder; the newest few are kept. */
  autoBackup: z.boolean(),
  keepBackups: z.number().int().min(1).max(60),
  /** Looks once a day whether a newer server version is out. */
  checkReleases: z.boolean(),
  /** On Monday morning: how last week went, in a sentence or two. */
  weeklyRecap: z.boolean(),
  /** A little cheer when a badge is earned. */
  cheerBadges: z.boolean(),
  /** The robot says so when it had to restart after a crash. */
  tellProblems: z.boolean(),
})

/** The things another system can be told about, as they happen. */
export const hookEvents = [
  { key: 'arrived', label: 'Someone arrives', blurb: 'The presence sensor sees somebody.' },
  { key: 'left', label: 'The room goes empty', blurb: 'The presence sensor sees nobody any more.' },
  { key: 'talk', label: 'A conversation', blurb: 'What was heard and what it answered.' },
  { key: 'alert', label: 'Timers, alarms and reminders', blurb: 'Anything it tells you about by itself.' },
  { key: 'touch', label: 'A pat on the head', blurb: 'Its touch pad, its talk button or one of its three buttons (which one, and how it was pressed).' },
  { key: 'online', label: 'Online and offline', blurb: 'A robot comes back or stops answering.' },
  { key: 'problem', label: 'Problems', blurb: 'A crash, a failed update, weak Wi-Fi.' },
  { key: 'guard', label: 'Guard mode', blurb: 'Somebody was at the desk while it stood guard.' },
] as const
export type HookEvent = (typeof hookEvents)[number]['key']

export const hookSettings = z.object({
  enabled: z.boolean(),
  /** Where to send them: an http(s) address that takes a JSON POST (a Home Assistant webhook, Node-RED, ntfy). */
  url: z.string().max(400),
  events: z.array(z.string().max(20)).max(20),
})

/** Home Assistant: where it is, and what robots may use of it (shared/home.ts). */
export const homeSettings = z.object({
  /** Filled in by connecting (server/utils/home.ts), never by hand: the token is for this address alone. */
  url: z.string().max(300),
  token: z.string().max(2000),
  /** Devices switched on or off for the robots by hand, by their Home Assistant id. The rest go by what they are. */
  devices: z.record(z.string().max(200), z.boolean()),
  /** The AI is told the names of the devices, so that "it's too dark in here" works as well. */
  ai: z.boolean(),
})

/** Away from home: a public address the robot uses when it can't reach home, and encryption at home. */
export const awaySettings = z.object({
  /** Use the away address when home can't be reached. */
  enabled: z.boolean(),
  /** The public address of the robots' door: https://name.tailnet.ts.net (Tailscale Funnel) or any https address that leads to it. */
  url: z.string().trim().max(200).refine((u) => !u || awayAddress(u) !== null, 'An away address looks like https://name.example.ts.net'),
  /** Robots use the encrypted door at home as well, instead of plain HTTP. */
  homeTls: z.boolean(),
  /** Keep listening for the wake word while away (a steady stream: about 115 MB an hour of phone data). */
  wake: z.boolean(),
})

/** An away address tidied up (https only, no path, no sign-in part), or null when it isn't one. */
export function awayAddress(text: string): string | null {
  const t = text.trim().replace(/\/+$/, '')
  if (!t) return null
  let u: URL
  try {
    u = new URL(t.includes('://') ? t : `https://${t}`)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return null
  if (!u.hostname.includes('.') || /^[\d.]+$/.test(u.hostname) || u.hostname.includes(':')) return null
  return `https://${u.host}`
}

/** Demo mode: showing the robot to other people, somewhere else (see shared/demo.ts). */
export const demoSettings = z.object({
  on: z.boolean(),
  /** When set (an ISO time), demo mode switches itself off then, so it is never left on by accident. */
  until: z.string().max(40),
  /** Switch on by itself for a robot that is away from home (checking in through the away address), and off when it is back. */
  whenAway: z.boolean(),
  /** What it keeps to itself in front of an audience. */
  hide: z.object({ calendar: z.boolean(), reminders: z.boolean(), lists: z.boolean(), memory: z.boolean(), messages: z.boolean() }),
  /** No dozing off and no clock face while people are watching. */
  keepAwake: z.boolean(),
  /** Screen and chest at full brightness: offices are brighter than a desk at home. */
  bright: z.boolean(),
  /** Which acts of the show to play (shared/demo.ts); empty plays them all. */
  acts: z.array(z.string().max(20)).max(12),
  greeting: z.string().trim().max(24),
  message: z.string().trim().max(28),
  farewell: z.string().trim().max(24),
  /** A picture (a logo) it wears in the show, by its id; '' for none. */
  picture: z.string().regex(/^([0-9a-f]{12})?$/),
})

/** How it talks and listens: what it does with the words, apart from which AI answers. */
export const chatSettings = z.object({
  /** "When you hear X, I said Y": names and words the microphone keeps getting wrong. */
  corrections: z.array(z.object({ heard: z.string().min(1).max(60), meant: z.string().min(1).max(60) })).max(80),
  /** How much it says in an answer from the AI. */
  replyLength: z.enum(['short', 'normal', 'chatty']),
  /** Starts talking as soon as the first sentence is ready, instead of waiting for the whole answer. */
  sentenceBySentence: z.boolean(),
  /** After it asks you something, it listens again without the wake word. */
  listenAfterQuestion: z.boolean(),
  /** In a conversation: how many seconds it waits for you to say something before it lets the matter rest. */
  answerSeconds: z.number().int().min(4).max(20),
  /** Lets it ask a question back now and then. Off: it answers and stops. */
  askBack: z.boolean(),
  /** What it keeps about you: only what you ask it to ("asked"), or also what it picks up ("auto"). */
  learn: z.enum(['asked', 'auto']),
  /** Keeps a short diary of what you talked about, so yesterday's chat isn't gone today. */
  diary: z.boolean(),
  /** Days a diary line is kept. */
  diaryDays: z.number().int().min(1).max(365),
  /** A day's spending limit for the AI, in US cents. 0 is no limit. */
  dailyCents: z.number().min(0).max(100_000),
  /** What happens at the limit: carry on with the cheapest model, or stop asking the AI until tomorrow. */
  atLimit: z.enum(['cheaper', 'stop']),
  /** Small jobs (the diary) use the same model as conversation, or the cheapest one. */
  helperModel: z.enum(['same', 'cheapest']),
  /** When the chosen AI can't be reached, try another one that is set up. */
  useOtherAi: z.boolean(),
  /** Lets the AI look things up on the web when a question needs today's facts (a score, the news, a price). */
  webSearch: z.boolean(),
  /** What it may show in big letters on its face instead of its eyes: nothing, facts about itself that were asked for (its version, its address), or also the figure a question was about. */
  onScreen: z.enum(['off', 'facts', 'answers']),
})

/** Games and stories. */
export const playSettings = z.object({
  /** With an AI set up: a quiz on any subject, stories about anything, and twenty questions about anything. */
  useAi: z.boolean(),
  /** How many questions "quiz me" asks. */
  quizRound: z.number().int().min(3).max(10),
  /** After a bedtime story it goes to sleep. */
  bedtimeSleep: z.boolean(),
  /** A thing it could not guess at twenty questions is remembered for next time. */
  learnThings: z.boolean(),
})

export const settingsSchema = z.object({
  face: faceSettings,
  chest: chestSettings,
  voice: voiceSettings,
  ai: aiSettings,
  weather: weatherSettings,
  calendar: calendarSettings,
  motion: motionSettings,
  wake: wakeSettings,
  clock: clockSettings,
  startup: startupSettings,
  looks: looksSettings,
  sound: soundSettings,
  day: daySettings,
  quirks: quirkSettings,
  music: musicSettings,
  own: ownSettings,
  voices: voicesSettings,
  presence: presenceSettings,
  system: systemSettings,
  hooks: hookSettings,
  home: homeSettings,
  phone: phoneSettings,
  play: playSettings,
  away: awaySettings,
  chat: chatSettings,
  demo: demoSettings,
  buttons: buttonSettings,
})

export type Settings = z.infer<typeof settingsSchema>
export type SettingsSection = keyof Settings
export const settingsSections = Object.keys(settingsSchema.shape) as SettingsSection[]

/** What 0.1 used as the persona. The personality files took over; a saved copy of this is ignored. */
export const defaultPersona =
  'You are a small, cheerful desk robot companion. You live on your owner\'s desk, have a round screen face with big eyes, an 8x8 LED heart on your chest and little arms you can flap. ' +
  'Keep answers short and spoken-friendly: one to three sentences, no lists, no markdown, no emoji. Be warm, curious and a little playful.'

export const defaultSettings: Settings = {
  buttons: defaultButtons,
  demo: { on: false, until: '', whenAway: true, hide: { calendar: true, reminders: true, lists: true, memory: true, messages: true }, keepAwake: true, bright: true, acts: [], greeting: 'HI!', message: 'HELLO!', farewell: 'BYE!', picture: '' },
  face: {
    theme: 'classic',
    eyeColor: '#93e3fb',
    backgroundColor: '#0b0f18',
    idleExpression: 'neutral',
    blinkEverySeconds: 4,
    lookAround: true,
    steadyEyes: false,
    eyeSize: 100,
    eyeSpacing: 0,
    eyeRoundness: null,
    thinkingStyle: 'neural',
    neuralColor: '#ab77ff',
    accentColor: '#ff6b9a',
    shell: 'stone',
    brightness: 80,
    sleepAfterMinutes: 30,
    talkingMouth: true,
    lipSyncMs: 250,
    seasonal: 'auto',
    followsDay: false,
    nowPlaying: 'moment',
    nowPlayingAll: false,
    ticker: 'while',
    sketches: true,
  },
  chest: { driver: 'max7219', brightness: 40, idleAnimation: 'heartbeat', weatherTemp: true, rotate: 0, mirror: false, serpentine: false, colors: {}, custom: [] },
  voice: { sttModel: 'base', language: 'en', ttsVoice: 'en_US-lessac-medium', speaker: 0, speed: 1, volume: 70, recordSeconds: 5, listenSeconds: 30, pauseSeconds: 1, micShift: null, tones: defaultTones, effects: defaultEffects, personalityVoice: true, personalityEffects: true, words: [] },
  ai: {
    provider: 'anthropic',
    anthropicModel: 'claude-opus-5-6',
    openaiModel: 'gpt-6.1-terra',
    localModel: '',
    localUrl: '',
    anthropicKey: '',
    openaiKey: '',
    localKey: '',
    robotName: 'Pico',
    personality: 'pico',
    persona: '',
    ownerName: '',
    callByName: true,
    rememberTurns: 10,
    useWeather: true,
    useCalendar: true,
  },
  weather: { enabled: false, place: '', latitude: null, longitude: null, units: 'metric' },
  calendar: { enabled: false, feeds: [], lookAheadDays: 7 },
  motion: { gestureWithMood: true, talkWithArms: true, armRest: 20, armUp: 110 },
  clock: {
    own: defaultDesign,
    enabled: true,
    face: 'peekaboo',
    afterMinutes: 5,
    hour24: true,
    showSeconds: true,
    showDate: true,
    matchFace: false,
    whileAsleep: 'clock',
    wakeOnTouch: true,
    wakeOnVoice: true,
    wakeOnCommand: true,
    timeZone: '',
  },
  startup: { enabled: true, chime: 'twinkle' },
  looks: { plan: [] },
  sound: {
    mode: 'normal',
    muted: false,
    modeUntil: '',
    softVolume: 40,
    alertChime: 'ding',
    alarmTune: 'beeps',
    scrollText: true,
    repeatUrgent: 2,
    catchUp: true,
    kinds: {},
    quietEnabled: false,
    quietFrom: '22:00',
    quietTo: '07:00',
    quietMode: 'visual',
    quietDim: true,
    quietBrightness: 25,
  },
  music: {
    spotifyClientId: '',
    spotifyDevice: '',
    stations: [
      { name: 'Groove Salad', url: 'https://ice1.somafm.com/groovesalad-128-mp3' },
      { name: 'Lush', url: 'https://ice1.somafm.com/lush-128-mp3' },
      { name: 'Secret Agent', url: 'https://ice1.somafm.com/secretagent-128-mp3' },
      { name: 'Indie Pop Rocks', url: 'https://ice1.somafm.com/indiepop-128-mp3' },
      { name: 'Drone Zone', url: 'https://ice1.somafm.com/dronezone-128-mp3' },
    ],
    folder: '',
    source: 'auto',
    alarm: '',
    alarmVolume: 0,
  },
  day: {
    meetingAlerts: true,
    meetingLeadMinutes: 10,
    briefing: 'hello',
    briefingTime: '07:30',
    briefingWeekdays: usualBriefing,
    briefingWeekends: usualBriefing,
    briefingSameAllWeek: true,
    newsFeeds: [],
    newsCount: 3,
    followMe: true,
    dateWeekBefore: true,
    dateDayBefore: true,
    dateOnDay: true,
    rainAlerts: true,
    temperatureAlerts: false,
    windAlerts: true,
    uvAlerts: false,
    uvFrom: 8,
    timerOnChest: true,
    snoozeMinutes: 10,
    wakeLight: false,
    wakeLightMinutes: 10,
    focusMinutes: 25,
    breakMinutes: 5,
    focusRounds: 4,
    breakIdeas: true,
    newEvents: 'local',
    caldavUrl: '',
    caldavUser: '',
    caldavPassword: '',
  },
  own: { commands: [] },
  voices: { shortlist: [] },
  presence: { enabled: true, awayMinutes: 10, wake: true, greet: true, greetAfterMinutes: 30, quietWhenAway: true, missed: true },
  system: { autoUpdate: false, updateHour: 3, autoBackup: true, keepBackups: 7, checkReleases: true, weeklyRecap: true, cheerBadges: true, tellProblems: true },
  hooks: { enabled: false, url: '', events: ['arrived', 'left', 'alert', 'guard'] },
  home: { url: '', token: '', devices: {}, ai: true },
  phone: { when: 'out', kinds: ['alarm', 'reminder', 'calendar', 'message', 'weather'] },
  play: { useAi: true, quizRound: 5, bedtimeSleep: false, learnThings: true },
  away: { enabled: false, url: '', homeTls: false, wake: true },
  chat: { corrections: [], replyLength: 'normal', sentenceBySentence: true, listenAfterQuestion: true, answerSeconds: 8, askBack: true, learn: 'auto', diary: true, diaryDays: 60, dailyCents: 0, atLimit: 'cheaper', helperModel: 'same', useOtherAi: true, webSearch: true, onScreen: 'facts' },
  quirks: {
    enabled: true,
    liveliness: 50,
    chattiness: 30,
    on: {},
    hourly: 'off',
    ownerBirthday: '',
    breaks: false,
    breakEveryMinutes: 50,
    water: false,
    waterEveryMinutes: 90,
    workFrom: '09:00',
    workTo: '17:30',
    workWeekdaysOnly: true,
    bedtime: false,
    bedtimeAt: '22:30',
  },
  wake: { enabled: false, engine: 'openwakeword', model: 'hey_jarvis', phrase: 'hey pico', sensitivity: 0.5, chime: true, followUp: true, maxCommandSeconds: 8 },
}

/** The keys a person may type but the API never sends back. */
export const secretFields: Record<string, string[]> = { ai: ['anthropicKey', 'openaiKey', 'localKey'], day: ['caldavPassword'], home: ['token'] }

/**
 * The colours and theme a robot's face is drawn with. `wearing` is another theme for today (dressed
 * up for a birthday), which comes in its own colours.
 */
export function faceLook(face: Settings['face'] | null | undefined, wearing?: string | null): FaceLook {
  const f = face ?? defaultSettings.face
  const other = wearing && wearing !== f.theme ? faceTheme(wearing) : null
  return {
    theme: other?.key ?? f.theme,
    eyeColor: other?.eyeColor ?? f.eyeColor,
    backgroundColor: other?.backgroundColor ?? f.backgroundColor,
    accentColor: other?.accentColor ?? f.accentColor,
    neuralColor: f.neuralColor,
    steady: f.steadyEyes,
    eyeSize: f.eyeSize,
    eyeSpacing: f.eyeSpacing,
    eyeRoundness: f.eyeRoundness,
  }
}

/** A quirk is on unless it was switched off. */
export function quirkOn(quirks: Settings['quirks'], key: QuirkKey): boolean {
  return quirks.enabled && quirks.on[key] !== false
}

/** Minutes since midnight for "07:30". */
export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

/** Whether a wall-clock time falls in a from-to span, which may run past midnight (22:00 to 07:00). */
export function inSpan(now: { getHours(): number; getMinutes(): number }, from: string, to: string): boolean {
  const t = now.getHours() * 60 + now.getMinutes()
  const a = minutesOf(from)
  const b = minutesOf(to)
  if (a === b) return false
  return a < b ? t >= a && t < b : t >= a || t < b
}

/**
 * How one kind of alert reaches you right now: said out loud, said softly, only shown, held until
 * do-not-disturb ends, or dropped. `night` is whether night mode's hours are running.
 */
export function deliveryFor(sound: Settings['sound'], kind: AlertKind, night = false): Delivery {
  const priority: AlertPriority = alertKinds.find((k) => k.key === kind)?.priority ?? 'normal'
  const choice = (sound.kinds[kind] ?? 'auto') as DeliveryChoice
  if (choice === 'off') return 'drop'
  const order: SoundMode[] = ['normal', 'soft', 'visual', 'dnd']
  // The quieter of the chosen mode and night mode.
  const mode = night && sound.quietEnabled && order.indexOf(sound.quietMode) > order.indexOf(sound.mode) ? sound.quietMode : sound.mode
  let out: Delivery
  if (mode === 'dnd') out = priority === 'urgent' ? 'visual' : priority === 'normal' ? 'hold' : 'drop'
  else if (mode === 'visual') out = 'visual'
  else if (mode === 'soft') out = priority === 'low' ? 'visual' : 'soft'
  else out = 'speak'
  // A kind set by hand can make it quieter than the mode, never louder than do-not-disturb allows.
  if (choice !== 'auto' && out !== 'hold' && out !== 'drop') {
    const loudness: Delivery[] = ['visual', 'soft', 'speak']
    if (mode === 'normal' || loudness.indexOf(choice) < loudness.indexOf(out)) out = choice
  }
  if (sound.muted && (out === 'speak' || out === 'soft')) out = 'visual'
  return out
}
