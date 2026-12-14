import { z } from 'zod'
import { chestKeyPattern } from './chest'
import type { FaceLook } from './face'
import { expressionKeys, faceTheme, faceThemeKeys } from './face'
import { shellKeys } from './shell'
import { clockFaceKeys, validTimeZone } from './clock'
import { chimeKeys } from './startup'

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'A colour like #93e3fb')

export const faceSettings = z.object({
  /** The face theme: how the eyes are drawn (see shared/face.ts). */
  theme: z.enum(faceThemeKeys),
  eyeColor: color,
  backgroundColor: color,
  idleExpression: z.enum(expressionKeys),
  blinkEverySeconds: z.number().min(0).max(30),
  lookAround: z.boolean(),
  /** "neural": a little neural network lights up on the face while the AI works; "face": the thinking face. */
  thinkingStyle: z.enum(['neural', 'face']),
  neuralColor: color,
  /** Cheeks, hearts and sparkles. */
  accentColor: color,
  /** The body colour the portal draws the robot in (only the pictures; see shared/shell.ts). */
  shell: z.enum(shellKeys),
  brightness: z.number().min(5).max(100),
  sleepAfterMinutes: z.number().min(0).max(240),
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
  sttModel: z.enum(['tiny', 'base', 'small', 'medium', 'large-v3', 'distil-large-v3']),
  /** "auto" lets Whisper work out the language. */
  language: z.string().min(2).max(8),
  ttsVoice: z.string().min(1),
  speaker: z.number().int().min(0),
  /** Piper's length scale: above 1 is slower, below 1 faster. */
  speed: z.number().min(0.5).max(2),
  volume: z.number().min(0).max(100),
  recordSeconds: z.number().min(2).max(10),
})

export const aiSettings = z.object({
  provider: z.enum(['anthropic', 'openai', 'none']),
  anthropicModel: z.string(),
  openaiModel: z.string(),
  /** Write-only: the API returns whether one is saved, never the key. */
  anthropicKey: z.string(),
  openaiKey: z.string(),
  robotName: z.string().min(1).max(40),
  /** Which personality file every robot uses, unless a robot picks its own (personalities/*.md). */
  personality: z.string().max(40),
  /** Extra notes added to every personality: about the owner, the home, house rules of your own. */
  persona: z.string().max(4000),
  ownerName: z.string().max(60),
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
  feeds: z.array(z.object({ name: z.string(), url: z.string().url() })),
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
  /** A little beep when it hears the wake word. */
  chime: z.boolean(),
  /** After answering, keep listening a few seconds for a follow-up without the wake word. */
  followUp: z.boolean(),
  /** Longest command after the wake word, in seconds. */
  maxCommandSeconds: z.number().min(3).max(15),
})

export const clockSettings = z.object({
  /** Show a clock face instead of the eyes when nobody has been around for a while. */
  enabled: z.boolean(),
  face: z.enum(clockFaceKeys),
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
  neckCenter: z.number().min(0).max(180),
  neckRange: z.number().min(5).max(90),
  armRest: z.number().min(0).max(180),
  armUp: z.number().min(0).max(180),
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
})

export type Settings = z.infer<typeof settingsSchema>
export type SettingsSection = keyof Settings
export const settingsSections = Object.keys(settingsSchema.shape) as SettingsSection[]

/** What 0.1 used as the persona. The personality files took over; a saved copy of this is ignored. */
export const defaultPersona =
  'You are a small, cheerful desk robot companion. You live on your owner\'s desk, have a round screen face with big eyes, an 8x8 LED heart on your chest and little arms you can flap. ' +
  'Keep answers short and spoken-friendly: one to three sentences, no lists, no markdown, no emoji. Be warm, curious and a little playful.'

export const defaultSettings: Settings = {
  face: {
    theme: 'classic',
    eyeColor: '#93e3fb',
    backgroundColor: '#0b0f18',
    idleExpression: 'neutral',
    blinkEverySeconds: 4,
    lookAround: true,
    thinkingStyle: 'neural',
    neuralColor: '#ab77ff',
    accentColor: '#ff6b9a',
    shell: 'stone',
    brightness: 80,
    sleepAfterMinutes: 30,
  },
  chest: { driver: 'max7219', brightness: 40, idleAnimation: 'heartbeat', weatherTemp: true, rotate: 0, mirror: false, serpentine: false, colors: {}, custom: [] },
  voice: { sttModel: 'base', language: 'en', ttsVoice: 'en_US-lessac-medium', speaker: 0, speed: 1, volume: 70, recordSeconds: 5 },
  ai: {
    provider: 'anthropic',
    anthropicModel: 'claude-opus-5-5',
    openaiModel: 'gpt-5-mini',
    anthropicKey: '',
    openaiKey: '',
    robotName: 'Pico',
    personality: 'pico',
    persona: '',
    ownerName: '',
    rememberTurns: 10,
    useWeather: true,
    useCalendar: true,
  },
  weather: { enabled: false, place: '', latitude: null, longitude: null, units: 'metric' },
  calendar: { enabled: false, feeds: [], lookAheadDays: 7 },
  motion: { gestureWithMood: true, neckCenter: 90, neckRange: 35, armRest: 20, armUp: 110 },
  clock: {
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
  wake: { enabled: false, engine: 'openwakeword', model: 'hey_jarvis', phrase: 'hey pico', sensitivity: 0.5, chime: true, followUp: true, maxCommandSeconds: 8 },
}

/** Settings a single robot can have of its own; the rest it shares with every robot. */
export const robotOverrides = z.object({
  faceTheme: z.enum(faceThemeKeys).optional(),
  eyeColor: color.optional(),
  backgroundColor: color.optional(),
  shell: z.enum(shellKeys).optional(),
  idleExpression: z.enum(expressionKeys).optional(),
  idleAnimation: chestKey.optional(),
  /** This robot's own clock face. */
  clockFace: z.enum(clockFaceKeys).optional(),
  ttsVoice: z.string().optional(),
  speaker: z.number().int().min(0).optional(),
  persona: z.string().max(4000).optional(),
  /** This robot's own personality (personalities/*.md), instead of the shared one. */
  personality: z.string().max(40).optional(),
})
export type RobotOverrides = z.infer<typeof robotOverrides>

/** The keys a person may type but the API never sends back. */
export const secretFields: Record<string, string[]> = { ai: ['anthropicKey', 'openaiKey'] }

/**
 * The colours and theme a robot's face is drawn with: the shared face settings, with this robot's own
 * choices on top. A robot with its own theme but no colours of its own takes that theme's colours.
 */
export function faceLook(face: Settings['face'] | null | undefined, overrides: Record<string, unknown> = {}): FaceLook {
  const f = face ?? defaultSettings.face
  const o = overrides as RobotOverrides
  const own = o.faceTheme && o.faceTheme !== f.theme ? faceTheme(o.faceTheme) : null
  return {
    theme: o.faceTheme ?? f.theme,
    eyeColor: o.eyeColor ?? own?.eyeColor ?? f.eyeColor,
    backgroundColor: o.backgroundColor ?? own?.backgroundColor ?? f.backgroundColor,
    accentColor: own?.accentColor ?? f.accentColor,
    neuralColor: f.neuralColor,
  }
}
