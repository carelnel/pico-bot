// The song on a robot's face: the command that puts it there, and what the portal needs to draw the
// same thing (shared/playing.ts). Which song it is, is worked out in music.ts.
import type { PlayingCard } from '../../shared/playing'
import { MOMENT_SECONDS, playingCard } from '../../shared/playing'
import type { Command, RobotSummary } from '../../shared/protocol'

export interface Song {
  title: string
  artist?: string | null
  /** Seconds; left out when it has no end. */
  duration?: number | null
  /** How far into it, in seconds, right now. */
  at?: number
}

/** Can this robot put pictures and songs on its face? (It says so when it starts up.) */
export const hasPanels = (robot: Pick<RobotSummary, 'capabilities'> | null | undefined): boolean => Boolean(robot?.capabilities?.panels)

/** `mode` 'while' keeps it there for as long as it plays. `own`: the robot plays it itself. */
export function songCommand(song: Song, mode: 'moment' | 'while', how: { own?: boolean; ambient?: boolean } = {}): Command {
  return {
    type: 'playing',
    on: true,
    ...playingCard(song),
    at: Math.max(0, Math.floor(song.at ?? 0)),
    // What it plays itself starts when the command arrives; anything else has been going on meanwhile.
    ...(how.own ? { own: true } : { sent: Date.now() }),
    ...(mode === 'moment' ? { seconds: MOMENT_SECONDS } : {}),
    ...(how.ambient ? { ambient: true } : {}),
  }
}

const shown = new Map<string, PlayingCard & { began: number }>()

/** A song on its way to the robot: `at` is brought up to this moment, and the portal remembers what it shows. */
export function deliverSong(robotId: string, c: Command): Command {
  if (c.type !== 'playing') return c
  if (!c.on) {
    shown.delete(robotId)
    return c
  }
  const { sent, ...rest } = c
  const at = (c.at ?? 0) + (sent ? Math.max(0, Math.round((Date.now() - sent) / 1000)) : 0)
  shown.set(robotId, { title: c.title ?? [], artist: c.artist ?? [], duration: c.duration ?? 0, began: Date.now() - at * 1000 })
  return { ...rest, at }
}

export const songOn = (robotId: string) => shown.get(robotId)
