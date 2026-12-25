// The internet speed test: what the server, the portal's dial and the robot's face agree on.
// The server does the measuring (the robot's own Wi-Fi chip is far slower than a home line), with
// Measurement Lab's open NDT test, and tells whoever is watching how it is going.

export type SpeedPhase = 'waiting' | 'finding' | 'ping' | 'download' | 'upload' | 'done' | 'failed'

export interface SpeedResult {
  at: string
  /** Megabits per second. */
  down: number
  up: number
  /** Milliseconds to the test server and back, when it said. */
  ping: number | null
  /** Where the test server is ("Johannesburg, ZA"). */
  place: string
  robotId: string | null
}

export interface SpeedState {
  /** Whether the notice about Measurement Lab was read and speed tests were switched on. */
  agreed: boolean
  running: boolean
  phase: SpeedPhase
  /** The speed right now, while downloading or uploading. */
  mbps: number
  /** How far along this part is, 0 to 1. */
  progress: number
  down: number | null
  up: number | null
  ping: number | null
  place: string
  /** Why it failed, as a sentence. */
  error: string
  /** Earlier results, newest first. */
  history: SpeedResult[]
}

/** The speeds marked round the dial, evenly spaced: each step up is about double. */
export const DIAL_MARKS = [0, 5, 10, 25, 50, 100, 250, 500, 1000] as const
/** The dial sweeps three quarters of a circle, starting at the lower left. */
export const DIAL_SWEEP = 0.75
export const DIAL_START = 0.625

/** How far round the dial a speed is, 0 (empty) to 1 (off the scale). firmware/speed.py does the same sum. */
export function dialAmount(mbps: number): number {
  if (!(mbps > 0)) return 0
  const last = DIAL_MARKS.length - 1
  for (let i = 1; i <= last; i++) {
    if (mbps <= DIAL_MARKS[i]!) return (i - 1 + (mbps - DIAL_MARKS[i - 1]!) / (DIAL_MARKS[i]! - DIAL_MARKS[i - 1]!)) / last
  }
  return 1
}

/** A speed as shown: "8.4", "245", "1.2" with the unit beside it. */
export function speedFigure(mbps: number): { figure: string; unit: 'Mbps' | 'Gbps' } {
  if (mbps >= 995) return { figure: (mbps / 1000).toFixed(mbps >= 9950 ? 0 : 1), unit: 'Gbps' }
  return { figure: mbps >= 99.5 ? String(Math.round(mbps)) : mbps.toFixed(1), unit: 'Mbps' }
}

/** A speed as said: "245 megabits", "8 point 4 megabits", "1 point 2 gigabits". */
export function speedWords(mbps: number): string {
  // Tenths only matter on a slow line: "8 point 4", but "80", not "79 point 9".
  const { figure, unit } = speedFigure(mbps >= 10 && mbps < 995 ? Math.round(mbps) : mbps)
  const said = figure.replace(/\.0$/, '').replace('.', ' point ')
  return `${said} ${unit === 'Gbps' ? 'gigabit' : 'megabit'}${said === '1' ? '' : 's'}`
}

/**
 * One line for the robot, which it reads off a connection that stays open for the whole test:
 * "wait", "find", "ping 12" (milliseconds, -1 while it is being measured), "down 245.3 40",
 * "up 38.1 75" (speed, percent done), "done 245.3 38.1 12" (down, up, ping or -1) and "fail".
 */
/** A ping as shown: whole milliseconds, never 0 (a line in the same building still takes a moment). */
const ms = (ping: number | null) => (ping === null ? -1 : Math.max(1, Math.round(ping)))

export function speedLine(s: Pick<SpeedState, 'phase' | 'mbps' | 'progress' | 'down' | 'up' | 'ping'>): string {
  switch (s.phase) {
    case 'waiting': return 'wait'
    case 'finding': return 'find'
    case 'ping': return `ping ${ms(s.ping)}`
    case 'download': return `down ${s.mbps.toFixed(1)} ${Math.round(s.progress * 100)}`
    case 'upload': return `up ${s.mbps.toFixed(1)} ${Math.round(s.progress * 100)}`
    case 'done': return `done ${(s.down ?? 0).toFixed(1)} ${(s.up ?? 0).toFixed(1)} ${ms(s.ping)}`
    case 'failed': return 'fail'
  }
}
