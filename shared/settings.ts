import { z } from 'zod'
import { chestKeys } from './chest'
import { expressionKeys } from './face'

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'A colour like #93e3fb')

export const faceSettings = z.object({
  eyeColor: color,
  backgroundColor: color,
  idleExpression: z.enum(expressionKeys),
  blinkEverySeconds: z.number().min(0).max(30),
  lookAround: z.boolean(),
  /** "neural": a little neural network lights up on the face while the AI works; "face": the thinking face. */
  thinkingStyle: z.enum(['neural', 'face']),
  neuralColor: color,
  brightness: z.number().min(5).max(100),
  sleepAfterMinutes: z.number().min(0).max(240),
})

export const chestSettings = z.object({
  driver: z.enum(['max7219', 'ws2812']),
  brightness: z.number().min(1).max(100),
  idleAnimation: z.enum(chestKeys),
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  mirror: z.boolean(),
  /** WS2812 panels are often wired in a zig-zag. */
  serpentine: z.boolean(),
  colors: z.record(z.string(), color),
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
})

export type Settings = z.infer<typeof settingsSchema>
export type SettingsSection = keyof Settings
export const settingsSections = Object.keys(settingsSchema.shape) as SettingsSection[]

export const defaultPersona =
  'You are a small, cheerful desk robot companion. You live on your owner\'s desk, have a round screen face with big eyes, an 8x8 LED heart on your chest and little arms you can flap. ' +
  'Keep answers short and spoken-friendly: one to three sentences, no lists, no markdown, no emoji. Be warm, curious and a little playful.'

export const defaultSettings: Settings = {
  face: {
    eyeColor: '#93e3fb',
    backgroundColor: '#0b0f18',
    idleExpression: 'neutral',
    blinkEverySeconds: 4,
    lookAround: true,
    thinkingStyle: 'neural',
    neuralColor: '#ab77ff',
    brightness: 80,
    sleepAfterMinutes: 30,
  },
  chest: { driver: 'max7219', brightness: 40, idleAnimation: 'heartbeat', rotate: 0, mirror: false, serpentine: false, colors: {} },
  voice: { sttModel: 'base', language: 'en', ttsVoice: 'en_US-lessac-medium', speaker: 0, speed: 1, volume: 70, recordSeconds: 5 },
  ai: {
    provider: 'anthropic',
    anthropicModel: 'claude-opus-5-5',
    openaiModel: 'gpt-5-mini',
    anthropicKey: '',
    openaiKey: '',
    robotName: 'Pico',
    persona: defaultPersona,
    ownerName: '',
    rememberTurns: 10,
    useWeather: true,
    useCalendar: true,
  },
  weather: { enabled: false, place: '', latitude: null, longitude: null, units: 'metric' },
  calendar: { enabled: false, feeds: [], lookAheadDays: 7 },
  motion: { gestureWithMood: true, neckCenter: 90, neckRange: 35, armRest: 20, armUp: 110 },
}

/** Settings a single robot can have of its own; the rest it shares with every robot. */
export const robotOverrides = z.object({
  eyeColor: color.optional(),
  idleExpression: z.enum(expressionKeys).optional(),
  idleAnimation: z.enum(chestKeys).optional(),
  ttsVoice: z.string().optional(),
  speaker: z.number().int().min(0).optional(),
  persona: z.string().max(4000).optional(),
})
export type RobotOverrides = z.infer<typeof robotOverrides>

/** The keys a person may type but the API never sends back. */
export const secretFields: Record<string, string[]> = { ai: ['anthropicKey', 'openaiKey'] }
