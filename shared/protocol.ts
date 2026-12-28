// What the portal and a robot say to each other. Robots talk plain HTTP + JSON to /api/device/*,
// asking every couple of seconds whether there is something to do (a "heartbeat"). That keeps the
// MicroPython side small: no websockets, no open ports on the robot.
import type { TalkTrace } from './why'
import { z } from 'zod'
import { chestKeyPattern } from './chest'
import { partKeys, partStates } from './connected'
import { expressionKeys, gestureKeys } from './face'
import { clockFaceKeys } from './clock'
import { eyeMoveKeys } from './life'
import { buttonKeys } from './buttons'
import { pictureIdPattern } from './picture'
import { reaction, reactionKeys } from './reactions'
import { sketchKinds } from './sketch'
import type { TickerCard } from './ticker'
import { tickerKinds } from './ticker'

export const PROTOCOL_VERSION = 1
/** UDP port robots broadcast their hello on, and the server answers from. */
export const DISCOVERY_PORT = 41234
/** The robots' door: the same /api/device routes as the portal's port, encrypted, for paired robots only. */
export const DOOR_PORT = 8098
/** The name on the door's own certificate. Robots check for it whatever the server's address is. */
export const DOOR_NAME = 'pico-bot'

/** Set on things the robot does by itself (a fidget, a countdown): they don't count as someone being there, so it still rests on time. */
const ambient = z.boolean().optional()

/** Big letters on its face: see shared/card.ts. Firmware that doesn't know it keeps its eyes on. */
const sketchSchema = z.object({
  kind: z.enum(sketchKinds),
  n: z.number().int().min(0).max(999_999),
  of: z.number().int().min(-1).max(1440).optional(),
  from: z.number().int().min(0).max(1440).optional(),
  label: z.string().max(12).optional(),
  lines: z.array(z.string().max(12)).max(3).optional(),
})
const cardSchema = z.object({ title: z.string().max(12), lines: z.array(z.string().min(1).max(12)).min(1).max(3), seconds: z.number().min(1).max(60), sketch: sketchSchema.optional() })

export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('expression'), name: z.enum(expressionKeys), seconds: z.number().min(0).max(600).optional(), ambient }),
  z.object({ type: z.literal('chest'), name: z.string().regex(chestKeyPattern), seconds: z.number().min(0).max(600).optional(), ambient }),
  /** A reaction: the face, the chest and the arms doing one thing together (shared/reactions.ts). The robot keeps the time between them itself. */
  z.object({ type: z.literal('react'), name: z.enum(reactionKeys), ambient }),
  /** Something the eyes do by themselves, there being no neck: a nod, a shake, a roll (shared/life.ts). */
  z.object({ type: z.literal('eyes'), name: z.enum(eyeMoveKeys), ambient }),
  /** Frames drawn by the server (scrolling words, a countdown): 16 hex digits per frame, 8 rows from the top. */
  z.object({
    type: z.literal('matrix'),
    frames: z.string().regex(/^([0-9a-f]{16}){1,400}$/),
    ms: z.number().int().min(30).max(5000),
    /** How many times to play it before going back; 0 holds the last frame for `seconds`. */
    loops: z.number().int().min(0).max(10).optional(),
    seconds: z.number().min(1).max(600).optional(),
    /** What it says, for the history ("Scroll: tea time"). */
    label: z.string().max(60).optional(),
    ambient,
  }),
  z.object({
    type: z.literal('say'),
    text: z.string().min(1).max(1000),
    /** How to look while saying it (a timer going off, a reminder). */
    expression: z.enum(expressionKeys).optional(),
    chest: z.string().regex(chestKeyPattern).optional(),
    gesture: z.enum(gestureKeys).optional(),
    /** A chest drawing to wear while it speaks (a scene of a story), in place of the talking lights. */
    show: z.string().regex(chestKeyPattern).optional(),
    /** Shown on its face while it says this (shared/card.ts). */
    card: cardSchema.optional(),
  }),
  z.object({ type: z.literal('gesture'), name: z.enum(gestureKeys), ambient }),
  z.object({
    type: z.literal('servo'),
    left: z.number().min(0).max(180).optional(),
    right: z.number().min(0).max(180).optional(),
  }),
  /** Opens the microphone: for one question, or (`talk`) for a conversation. */
  z.object({ type: z.literal('listen'), talk: z.boolean().optional() }),
  /** Send what the microphone hears for a few seconds, for the Mic & speaker page. Only for robots with `micCheck` among their capabilities. */
  z.object({ type: z.literal('mic_check'), seconds: z.number().int().min(2).max(30) }),
  z.object({ type: z.literal('thinking'), on: z.boolean() }),
  z.object({ type: z.literal('text'), text: z.string().min(1).max(40), seconds: z.number().min(1).max(60).optional(), card: cardSchema.optional() }),
  z.object({ type: z.literal('identify') }),
  z.object({ type: z.literal('sleep') }),
  /** A clock face instead of the eyes: for some seconds, or until someone wakes it (on: false brings the eyes back). */
  z.object({ type: z.literal('clock'), on: z.boolean(), seconds: z.number().min(1).max(600).optional(), face: z.enum(clockFaceKeys).optional(), ambient }),
  z.object({ type: z.literal('reboot') }),
  /** Another Wi-Fi network to remember (for the next place it is plugged in), or one to forget. */
  // Which pins a presence sensor, a volume knob and the touch buttons are on (-1: not fitted). The robot restarts to use them.
  z.object({ type: z.literal('parts'), presence_pin: z.number().int().min(-1).max(48).optional(), enc_clk: z.number().int().min(-1).max(48).optional(), enc_dt: z.number().int().min(-1).max(48).optional(), enc_sw: z.number().int().min(-1).max(48).optional(), enc_steps: z.number().int().min(1).max(4).optional(), enc_reverse: z.boolean().optional(), btn_left: z.number().int().min(-1).max(48).optional(), btn_center: z.number().int().min(-1).max(48).optional(), btn_right: z.number().int().min(-1).max(48).optional(), btn_high: z.array(z.enum(buttonKeys)).max(3).optional(),
    // 0.23: parts its config.py was made without (or with), switched on or off.
    audio: z.boolean().optional(), servos: z.boolean().optional(), matrix: z.enum(['max7219', 'ws2812', 'none']).optional(), touch: z.enum(['pad', 'cst816s', 'none']).optional() }),
  z.object({ type: z.literal('wifi'), ssid: z.string().min(1).max(32).optional(), password: z.string().max(64).optional(), forget: z.string().min(1).max(32).optional() }),
  /** 0.17: change to this network now and prefer it from then on. Without a password it uses the one it knows.
   *  When that doesn't work out, or the server can't be reached there, it goes back to the best of the others. */
  z.object({ type: z.literal('wifi_join'), ssid: z.string().min(1).max(32), password: z.string().max(64).optional() }),
  /** 0.17: no preferred network any more: the strongest one it knows, as before a choice was made. */
  z.object({ type: z.literal('wifi_auto') }),
  /** 0.17: report the networks around it, once or every few seconds for a while. */
  z.object({ type: z.literal('wifi_scan'), seconds: z.number().min(0).max(120).optional() }),
  /** A look at every fitted part in turn, or at one of them (firmware/checkup.py). What it measured comes back as a note. */
  z.object({ type: z.literal('selftest'), part: z.enum(['screen', 'chest', 'speaker', 'mic', 'arms', 'sensor', 'knob', 'touch', 'button', 'buttons']).optional() }),
  /** 0.23: look which parts are really connected (firmware/probe.py). The answer is the report `parts`. Only for robots with `findParts` among their capabilities. */
  z.object({ type: z.literal('find_parts') }),
  /** Fetch the program files from the server and restart with them. */
  z.object({ type: z.literal('update'), files: z.array(z.string().regex(/^[a-z0-9_]+\.py$/)).min(1).max(40), version: z.string().max(20) }),
  /** Play a stream of sound from the server (a path under /api/device/) until it ends or is stopped. */
  z.object({ type: z.literal('music'), path: z.string().regex(/^\/api\/device\/music\/[\w./?=&%-]+$/).max(300), title: z.string().max(80).optional() }),
  z.object({ type: z.literal('music_stop') }),
  /** Diagnostics (0.10): list the files on the robot, send one of them, or delete one of its logs. */
  z.object({ type: z.literal('files') }),
  z.object({ type: z.literal('read'), name: z.string().regex(/^[\w.-]{1,40}$/) }),
  z.object({ type: z.literal('remove'), name: z.string().regex(/^error(\.old)?\.log$/) }),
  /** 0.12: use the away address for a few minutes although home is in reach (to try it out), or go back home. */
  z.object({ type: z.literal('route'), to: z.enum(['away', 'home']), minutes: z.number().min(1).max(30).optional() }),
  /**
   * The show (shared/demo.ts): the robot plays it by itself, start to finish, with or without the
   * server. `score` is the acts to play; left out, it plays the one it was given with its settings.
   */
  z.object({ type: z.literal('show'), act: z.string().max(20).optional(), score: z.array(z.object({ k: z.string().max(20), n: z.string().max(10).optional(), s: z.array(z.array(z.union([z.string().max(6400), z.number()])).min(1).max(40)).max(80) })).max(12).optional() }),
  z.object({ type: z.literal('show_stop') }),
  /** A dial on its face that follows the speed test the server is running (it reads /api/device/speedtest until the test is over). */
  z.object({ type: z.literal('speedtest') }),
  /** A picture on its face (shared/picture.ts): for some seconds, or until it is taken away, touched or given another face. */
  z.object({ type: z.literal('picture'), on: z.boolean(), picture: z.string().regex(pictureIdPattern).optional(), seconds: z.number().min(1).max(600).optional(), name: z.string().max(40).optional() }).refine((c) => !c.on || c.picture, 'Which picture?'),
  /**
   * What is playing, on its face (shared/playing.ts), `at` seconds into the song: for some seconds, or
   * for as long as it lasts. `own`: the robot plays it itself, so it knows when it ends. `sent`: when
   * `at` was true (ms), for the server to add the time the command waited.
   */
  z.object({ type: z.literal('playing'), on: z.boolean(), title: z.array(z.string().max(20)).max(3).optional(), artist: z.array(z.string().max(20)).max(2).optional(), duration: z.number().int().min(0).optional(), at: z.number().int().min(0).optional(), sent: z.number().optional(), seconds: z.number().min(1).max(600).optional(), own: z.boolean().optional(), ambient }),
  /**
   * Something that runs for a while, on its face (shared/ticker.ts): the stopwatch, a timer, counting.
   * `at`: how long it has been running (ms), worked out from `began` (a moment, ms) when the robot is
   * handed it. Off: what is running stops; `all`, counting and breathing too.
   */
  z.object({
    type: z.literal('ticker'),
    on: z.boolean(),
    all: z.boolean().optional(),
    kind: z.enum(tickerKinds).optional(),
    label: z.string().max(12).optional(),
    total: z.number().int().min(0).optional(),
    from: z.number().int().min(0).max(999).optional(),
    down: z.boolean().optional(),
    paused: z.boolean().optional(),
    began: z.number().optional(),
    at: z.number().int().min(0).optional(),
    seconds: z.number().min(1).max(600).optional(),
    ambient,
  }).refine((c) => !c.on || (c.kind && (c.kind === 'stopwatch' || c.total)), 'What is running, and for how long?'),
])
export type Command = z.infer<typeof commandSchema>
export type CommandType = Command['type']

export const commandLabels: Record<CommandType, string> = {
  expression: 'Face',
  react: 'Reaction',
  eyes: 'Eyes',
  chest: 'Chest',
  matrix: 'Chest',
  say: 'Say',
  gesture: 'Gesture',
  servo: 'Move',
  listen: 'Listen',
  mic_check: 'Microphone',
  thinking: 'Thinking',
  text: 'Show text',
  identify: 'Identify',
  sleep: 'Sleep',
  clock: 'Clock',
  reboot: 'Restart',
  wifi: 'Wi-Fi',
  wifi_join: 'Wi-Fi',
  wifi_auto: 'Wi-Fi',
  wifi_scan: 'Wi-Fi',
  parts: 'Parts',
  selftest: 'Self-test',
  find_parts: 'Parts',
  update: 'Update',
  music: 'Music',
  music_stop: 'Music',
  files: 'Diagnostics',
  read: 'Diagnostics',
  remove: 'Diagnostics',
  route: 'Connection',
  show: 'Show',
  show_stop: 'Show',
  speedtest: 'Speed test',
  picture: 'Picture',
  playing: 'Music',
  ticker: 'Timer',
}

export function describeCommand(c: Command): string {
  switch (c.type) {
    case 'expression':
      return `Face: ${c.name}`
    case 'react':
      return `Reaction: ${reaction(c.name)?.label ?? c.name}`
    case 'eyes':
      return `Eyes: ${c.name}`
    case 'chest':
      return `Chest: ${c.name}`
    case 'matrix':
      return c.label ? `Chest: ${c.label}` : 'Chest: drawn frames'
    case 'say':
      return `Say "${c.text}"`
    case 'gesture':
      return `Gesture: ${c.name.replace('_', ' ')}`
    case 'servo':
      return `Move arms (${(['left', 'right'] as const).filter((k) => c[k] !== undefined).map((k) => `${k} ${c[k]}°`).join(', ')})`
    case 'listen':
      return c.talk ? 'Start a conversation' : 'Start listening'
    case 'mic_check':
      return 'Check the microphone'
    case 'thinking':
      return c.on ? 'Thinking animation on' : 'Thinking animation off'
    case 'text':
      return `Show "${c.text}"`
    case 'identify':
      return 'Identify (wave and blink)'
    case 'sleep':
      return 'Go to sleep'
    case 'clock':
      return c.on ? `Show the clock${c.seconds ? ` for ${c.seconds} s` : ''}` : 'Back to the eyes'
    case 'reboot':
      return 'Restart'
    case 'parts':
      return c.audio !== undefined || c.servos !== undefined || c.matrix || c.touch ? 'Switch a part on or off (restarts)' : 'New pins for the sensor, knob or buttons (restarts)'
    case 'wifi':
      return c.forget ? `Forget the Wi-Fi network ${c.forget}` : `Remember the Wi-Fi network ${c.ssid}`
    case 'wifi_join':
      return `Change to the Wi-Fi network ${c.ssid}`
    case 'wifi_auto':
      return 'Pick the strongest Wi-Fi by itself'
    case 'wifi_scan':
      return 'Look for Wi-Fi networks'
    case 'selftest':
      return 'Self-test'
    case 'find_parts':
      return 'Check what is connected'
    case 'update':
      return `Update to ${c.version}`
    case 'music':
      return c.title ? `Play ${c.title}` : 'Play music'
    case 'music_stop':
      return 'Stop the music'
    case 'files':
      return 'List its files'
    case 'read':
      return `Read ${c.name}`
    case 'remove':
      return `Delete ${c.name}`
    case 'route':
      return c.to === 'away' ? `Use the away address for ${c.minutes ?? 5} minutes` : 'Back to the home connection'
    case 'show':
      return c.act ? `Play the show: ${c.act}` : 'Play the show'
    case 'show_stop':
      return 'Stop the show'
    case 'speedtest':
      return 'Show the speed test'
    case 'picture':
      return c.on ? `Show ${c.name ? `the picture "${c.name}"` : 'a picture'}${c.seconds ? ` for ${c.seconds} s` : ''}` : 'Take the picture away'
    case 'ticker':
      return !c.on ? 'Take the timer off its face' : `On its face: ${c.kind === 'count' ? 'counting' : c.kind === 'breathe' ? 'breathing' : c.kind === 'focus' ? 'the focus session' : c.kind === 'break' ? 'the break' : `the ${c.kind}`}${c.kind === 'timer' && c.label ? ` (${c.label.toLowerCase()})` : ''}`
    case 'playing':
      return c.on ? `On its face: ${[(c.title ?? []).join(' '), (c.artist ?? []).join(' ')].filter(Boolean).join(', ')}` : 'Take the song off its face'
  }
}

/** What a robot says when it says hello (first boot, or after losing its pairing). */
export const announceSchema = z.object({
  id: z.string().min(4).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  /** A random secret the robot made on first boot. Once paired, it is the robot's password. */
  secret: z.string().min(16).max(128),
  name: z.string().max(40).optional(),
  board: z.string().max(40).optional(),
  firmware: z.string().max(20).optional(),
  ip: z.string().max(45).optional(),
  mac: z.string().max(32).optional(),
  capabilities: z.record(z.string(), z.unknown()).optional(),
})
export type Announce = z.infer<typeof announceSchema>

/** What a robot reports on every heartbeat. */
export const robotStateSchema = z.object({
  expression: z.string().max(20).nullish(),
  chest: z.string().max(20).nullish(),
  mode: z.string().max(20).nullish(), // idle, listening, thinking, speaking, sleeping, clock, show
  rssi: z.number().nullish(),
  uptime: z.number().nullish(),
  freeMemory: z.number().nullish(),
  ip: z.string().max(45).nullish(),
  firmware: z.string().max(20).nullish(),
  /** The Wi-Fi network it is on, and the ones it remembers (names only). */
  ssid: z.string().max(40).nullish(),
  networks: z.array(z.string().max(40)).max(10).nullish(),
  /** The network picked in the portal, which it tries first (0.17). Empty: it takes the strongest. */
  pick: z.string().max(40).nullish(),
  music: z.boolean().nullish(),
  /** The picture that is on its face ('' for none). */
  picture: z.string().max(20).nullish(),
  /** With a presence sensor: whether somebody is there. */
  present: z.boolean().nullish(),
  /** Diagnostics (0.10): storage and memory in bytes, the chip's temperature, why it last restarted,
   *  and the longest its input loop was held up since the last heartbeat (ms). */
  storageFree: z.number().nullish(),
  storageTotal: z.number().nullish(),
  memoryTotal: z.number().nullish(),
  temp: z.number().nullish(),
  resetCause: z.string().max(12).nullish(),
  lag: z.number().nullish(),
  /** How it reaches the server (0.12): 'home' (plain, as always), 'door' (home, encrypted) or 'away'
   *  (the away address). `tlsMs` is how long its last encrypted connection took to set up. */
  link: z.string().max(8).nullish(),
  tlsMs: z.number().nullish(),
  /** Set by the server, not the robot: this check-in came in through the encrypted door. */
  secure: z.boolean().nullish(),
})

/** What a robot sends outside the heartbeat: a crash it wrote down, its file list, a file, update progress. */
export const deviceReportSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('crash'), text: z.string().max(4000) }),
  z.object({ kind: z.literal('files'), free: z.number().nullish(), total: z.number().nullish(), files: z.array(z.tuple([z.string().max(60), z.number()])).max(80) }),
  z.object({ kind: z.literal('file'), name: z.string().max(60), size: z.number(), text: z.string().max(9000), cut: z.boolean().optional() }),
  /** The networks it hears, strongest first: [name, dBm, locked, access points with that name, known to it]. */
  z.object({ kind: z.literal('networks'), nets: z.array(z.tuple([z.string().max(40), z.number(), z.number(), z.number(), z.number()])).max(40) }),
  /** What it found on its wires (firmware/probe.py): [part, state, words], and which pin each wire is on. */
  z.object({ kind: z.literal('parts'), parts: z.array(z.tuple([z.enum(partKeys), z.enum(partStates), z.string().max(400)])).max(20), pins: z.record(z.string().max(20), z.number().int()).optional() }),
  z.object({ kind: z.literal('progress'), step: z.number().int().min(0).max(100), total: z.number().int().min(1).max(100) }),
])
export type RobotState = z.infer<typeof robotStateSchema>

export const heartbeatSchema = z.object({
  state: robotStateSchema.optional(),
  configVersion: z.number().nullish(),
  /** Results of commands since the last heartbeat. */
  done: z.array(z.object({ id: z.number().int(), ok: z.boolean(), error: z.string().max(200).nullish() })).max(100).optional(),
  /**
   * Things that happened on the robot: a touch, a button press. Only the newest 100 are looked at.
   * A longer list is not refused: firmware up to 0.10 keeps everything that happened while the
   * server was away and sends it again until it is taken, so a refusal would lock that robot out.
   */
  events: z.array(z.object({ type: z.string().max(20), detail: z.string().max(200).nullish() })).max(5000).transform((list) => list.slice(-100)).optional(),
})

/** A Wi-Fi network as a robot hears it. `points`: how many access points share the name. */
export interface NearbyNetwork { ssid: string; rssi: number; locked: boolean; points: number; known: boolean }

/** What the virtual robot is called until somebody names it. */
export const VIRTUAL_NAME = 'Virtual robot'

export interface RobotSummary {
  id: string
  name: string
  board: string | null
  firmware: string | null
  ip: string | null
  status: 'pending' | 'paired'
  online: boolean
  firstSeen: string
  lastSeen: string | null
  lastActive: string | null
  state: RobotState
  capabilities: Record<string, unknown>
  /** The room it stands in ("Kitchen"), when it was given one. */
  room?: string | null
  /** Waiting to be paired while a robot with this id already is: approving it replaces that one. */
  again?: boolean
  /** The song on its face, while its state says 'playing': what it says and when it began (ms). */
  song?: { title: string[]; artist: string[]; duration: number; began: number }
  /** What is running on its face, while its state says 'ticker', and when it began (ms). */
  ticker?: { card: TickerCard; began: number }
  /** A robot that lives in a browser tab (the Virtual robot page), for trying things without the parts. */
  virtual?: boolean
}

export interface CommandRecord {
  id: number
  robotId: string
  type: CommandType
  payload: Command
  summary: string
  source: 'portal' | 'ai' | 'system' | 'quirk'
  status: 'queued' | 'sent' | 'done' | 'failed' | 'expired'
  error: string | null
  createdAt: string
  sentAt: string | null
  doneAt: string | null
}

export interface ConversationRecord {
  id: number
  robotId: string
  heard: string
  reply: string
  expression: string | null
  ms: number
  createdAt: string
  /** How the answer came to be. Missing for conversations from before this was kept. */
  why?: TalkTrace
}

/** A robot is online while its heartbeats keep coming; it sends one every couple of seconds. */
export const ONLINE_WINDOW_MS = 15_000
