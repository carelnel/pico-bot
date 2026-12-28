// The list of changes to the settings (server/utils/changes.ts keeps it, the Earlier settings page
// shows it), and plain words for each setting.
import type { SettingsSection } from './settings'

export interface ChangeEntry {
  /** Whose setting it is; null for what all robots share. */
  robotId: string | null
  section: string
  key: string
  /** Left out: the robot had none of its own and followed the shared value. */
  before?: unknown
  after?: unknown
  /** The shared value it followed then, where the robot had none of its own. */
  followed?: { before?: unknown; after?: unknown }
  /** A key or password: only that it changed is known. */
  secret?: boolean
}
export interface SettingChange {
  id: number
  at: string
  /** What did it, when it wasn't somebody saving a page ("Copied from Pico"). */
  what: string | null
  undoOf: number | null
  undone: boolean
  canUndo: boolean
  /** One of its values was changed again later. */
  since: boolean
  entries: ChangeEntry[]
}

/** The page a section is on, as the menu calls it. */
export const sectionPages: Record<SettingsSection, string> = {
  face: 'Face', chest: 'Chest', voice: 'Voice', ai: 'Brain', weather: 'Weather', calendar: 'Calendar', motion: 'Arms', wake: 'Wake word', clock: 'Clock',
  startup: 'Power-on show', sound: 'Sound & alerts', day: 'Your day', quirks: 'Quirks & habits', music: 'Music', own: 'Your own commands', presence: 'Presence sensor',
  system: 'System', hooks: 'Other systems', home: 'Smart home', play: 'Games & stories', away: 'Away from home', chat: 'Conversation', demo: 'Demo mode', buttons: 'Buttons', phone: 'Phone alerts', voices: 'Voice shortlist', looks: 'Whole looks',
}

/** Settings whose name in the code says too little. Everything else is read out of that name. */
const words: Record<string, string> = {
  'face.shell': 'Body colour', 'face.sleepAfterMinutes': 'Dozes off after (minutes)', 'face.blinkEverySeconds': 'Blinks every (seconds)', 'face.lookAround': 'Glances around',
  'face.idleExpression': 'Resting face', 'face.lipSyncMs': 'Mouth timing (ms)', 'face.thinkingStyle': 'While it thinks', 'face.neuralColor': 'Thinking colour', 'face.seasonal': 'Seasonal looks', 'face.followsDay': 'The day may change its look',
  'face.talkingMouth': 'Mouth moves when it talks', 'face.nowPlaying': 'The song on its face', 'face.nowPlayingAll': 'Also songs you started elsewhere', 'face.ticker': 'Timers and the stopwatch on its face', 'face.sketches': 'Drawings with its answers', 'looks.plan': 'Looks by time of day', 'demo.picture': 'Picture in the show',
  'chest.driver': 'Kind of LED matrix', 'chest.idleAnimation': 'Resting animation', 'chest.weatherTemp': 'Temperature after the weather', 'chest.rotate': 'Turned (degrees)', 'chest.serpentine': 'Zig-zag wiring', 'chest.custom': 'Your own drawings',
  'voice.ttsVoice': 'Voice', 'voice.sttModel': 'Whisper model', 'voice.recordSeconds': 'Recording length (seconds)', 'voice.listenSeconds': 'Longest it listens (seconds)', 'voice.pauseSeconds': 'Pause before it answers (seconds)', 'voice.micShift': 'Microphone loudness (lower is louder)',
  'voice.tones': 'Listening tones', 'wake.chime': 'Listening tone after the wake word',
  'ai.provider': 'Which AI', 'ai.anthropicKey': 'Claude key', 'ai.openaiKey': 'OpenAI key', 'ai.anthropicModel': 'Claude model', 'ai.openaiModel': 'OpenAI model', 'ai.localModel': 'Model on your own AI', 'ai.localUrl': 'Address of your own AI', 'ai.localKey': 'Key of your own AI', 'chat.useOtherAi': 'Tries another AI', 'ai.robotName': 'Name', 'ai.ownerName': 'What it calls you', 'ai.callByName': 'Calls you by your name', 'ai.persona': 'Notes for this robot', 'ai.rememberTurns': 'How much of the chat it remembers',
  'day.caldavPassword': 'Calendar password', 'clock.hour24': '24-hour time', 'clock.afterMinutes': 'Shows after (minutes)', 'clock.enabled': 'Clock while resting',
  'clock.own': 'Your own clock face', 'clock.matchFace': 'Clock in the colours of its face', 'day.followMe': 'Reminders follow you', 'day.briefingWeekdays': 'Briefing on weekdays', 'day.briefingWeekends': 'Briefing at the weekend', 'day.briefingSameAllWeek': 'The same briefing all week',
  'day.newsFeeds': 'News sites', 'day.newsCount': 'How many headlines', 'day.dateWeekBefore': 'Dates: a week before', 'day.dateDayBefore': 'Dates: the day before', 'day.dateOnDay': 'Dates: on the day', 'day.uvAlerts': 'UV warnings', 'day.uvFrom': 'UV warning from', 'day.caldavUrl': 'Calendar address', 'day.caldavUser': 'Calendar user name', 'day.newEvents': 'Where new events go',
  'chat.answerSeconds': 'How long it waits for you to go on (seconds)', 'chat.onScreen': 'Answers as text on its face', 'chat.listenAfterQuestion': 'Listens after it asks something', 'phone.when': 'When your phone is told', 'phone.kinds': 'What your phone is told', 'voices.shortlist': 'Voices on the shortlist',
  'home.devices': 'What it may use', 'home.ai': 'The AI knows your devices', 'own.commands': 'Commands', 'calendar.feeds': 'Calendars', 'motion.armRest': 'Arms at rest', 'motion.armUp': 'Arms up', 'system.keepBackups': 'Backups to keep', 'system.updateHour': 'Hour to update',
}

const readable = (key: string) => key.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase().replace(/\bcolor/g, 'colour').replace(/^./, (c) => c.toUpperCase())

export const settingLabel = (section: string, key: string): string => words[`${section}.${key}`] ?? (key === 'enabled' ? 'Switched on' : readable(key))
export const labelledSettings = Object.keys(words)

const count = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`

/** A value in a few words. Undefined for something with too many parts to show in a line. */
export function settingValue(value: unknown): string | undefined {
  if (value === true) return 'on'
  if (value === false) return 'off'
  if (value === null || value === '') return 'nothing'
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000)
  if (typeof value === 'string') return value.length > 60 ? `${value.slice(0, 57).trimEnd()}…` : value
  if (Array.isArray(value)) return value.length && value.length <= 4 && value.every((v) => typeof v === 'string' && v.length < 24) ? value.join(', ') : count(value.length)
  return undefined
}

/** "on → off". Null when the two can't be told apart in a few words. */
export function changeWords(e: ChangeEntry): { from: string; to: string } | null {
  if (e.secret) return null
  const say = (side: 'before' | 'after') => (side in e ? settingValue(e[side]) : e.followed && side in e.followed ? settingValue(e.followed[side]) : 'the shared one')
  const [from, to] = [say('before'), say('after')]
  return from === undefined || to === undefined || from === to ? null : { from, to }
}
