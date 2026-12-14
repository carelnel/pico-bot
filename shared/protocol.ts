// What the portal and a robot say to each other. Robots talk plain HTTP + JSON to /api/device/*,
// asking every couple of seconds whether there is something to do (a "heartbeat"). That keeps the
// MicroPython side small: no websockets, no open ports on the robot.
import { z } from 'zod'
import { chestKeyPattern } from './chest'
import { expressionKeys, gestureKeys } from './face'

export const PROTOCOL_VERSION = 1
/** UDP port robots broadcast their hello on, and the server answers from. */
export const DISCOVERY_PORT = 41234

export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('expression'), name: z.enum(expressionKeys), seconds: z.number().min(0).max(600).optional() }),
  z.object({ type: z.literal('chest'), name: z.string().regex(chestKeyPattern), seconds: z.number().min(0).max(600).optional() }),
  z.object({
    type: z.literal('say'),
    text: z.string().min(1).max(1000),
    /** How to look while saying it (a timer going off, a reminder). */
    expression: z.enum(expressionKeys).optional(),
    chest: z.string().regex(chestKeyPattern).optional(),
    gesture: z.enum(gestureKeys).optional(),
  }),
  z.object({ type: z.literal('gesture'), name: z.enum(gestureKeys) }),
  z.object({
    type: z.literal('servo'),
    neck: z.number().min(0).max(180).optional(),
    left: z.number().min(0).max(180).optional(),
    right: z.number().min(0).max(180).optional(),
  }),
  z.object({ type: z.literal('listen') }),
  z.object({ type: z.literal('thinking'), on: z.boolean() }),
  z.object({ type: z.literal('text'), text: z.string().min(1).max(40), seconds: z.number().min(1).max(60).optional() }),
  z.object({ type: z.literal('identify') }),
  z.object({ type: z.literal('sleep') }),
  /** A clock face instead of the eyes: for some seconds, or until someone wakes it (on: false brings the eyes back). */
  z.object({ type: z.literal('clock'), on: z.boolean(), seconds: z.number().min(1).max(600).optional() }),
  z.object({ type: z.literal('reboot') }),
])
export type Command = z.infer<typeof commandSchema>
export type CommandType = Command['type']

export const commandLabels: Record<CommandType, string> = {
  expression: 'Face',
  chest: 'Chest',
  say: 'Say',
  gesture: 'Gesture',
  servo: 'Move',
  listen: 'Listen',
  thinking: 'Thinking',
  text: 'Show text',
  identify: 'Identify',
  sleep: 'Sleep',
  clock: 'Clock',
  reboot: 'Restart',
}

export function describeCommand(c: Command): string {
  switch (c.type) {
    case 'expression':
      return `Face: ${c.name}`
    case 'chest':
      return `Chest: ${c.name}`
    case 'say':
      return `Say "${c.text}"`
    case 'gesture':
      return `Gesture: ${c.name.replace('_', ' ')}`
    case 'servo':
      return `Move servos (${['neck', 'left', 'right'].filter((k) => c[k as 'neck'] !== undefined).map((k) => `${k} ${c[k as 'neck']}°`).join(', ')})`
    case 'listen':
      return 'Start listening'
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
  mode: z.string().max(20).nullish(), // idle, listening, thinking, speaking, sleeping
  rssi: z.number().nullish(),
  uptime: z.number().nullish(),
  freeMemory: z.number().nullish(),
  ip: z.string().max(45).nullish(),
  firmware: z.string().max(20).nullish(),
})
export type RobotState = z.infer<typeof robotStateSchema>

export const heartbeatSchema = z.object({
  state: robotStateSchema.optional(),
  configVersion: z.number().nullish(),
  /** Results of commands since the last heartbeat. */
  done: z.array(z.object({ id: z.number(), ok: z.boolean(), error: z.string().max(200).nullish() })).optional(),
  /** Things that happened on the robot: a touch, a button press. */
  events: z.array(z.object({ type: z.string().max(20), detail: z.string().max(200).nullish() })).optional(),
})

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
  overrides: Record<string, unknown>
  capabilities: Record<string, unknown>
}

export interface CommandRecord {
  id: number
  robotId: string
  type: CommandType
  payload: Command
  summary: string
  source: 'portal' | 'ai' | 'system'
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
}

/** A robot is online while its heartbeats keep coming; it sends one every couple of seconds. */
export const ONLINE_WINDOW_MS = 15_000
