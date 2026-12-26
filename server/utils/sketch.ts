// Which robots get the small drawings that go with an answer (shared/sketch.ts).
import type { ScreenCard } from '../../shared/card'
import type { RobotSummary } from '../../shared/protocol'
import { getRobot } from './robots'
import { settingsFor } from './settings'

/** Can this robot draw them? (It says so when it starts up.) */
export const hasSketches = (robot: Pick<RobotSummary, 'capabilities'> | null | undefined): boolean => Boolean(robot?.capabilities?.sketches)

/** The card with a drawing for this robot, or nothing: when it can't draw it, or shouldn't. */
export function sketchFor(robotId: string | null | undefined, card: ScreenCard | undefined): ScreenCard | undefined {
  if (!robotId || !card || !settingsFor(robotId).face.sketches) return undefined
  try {
    return hasSketches(getRobot(robotId)) ? card : undefined
  } catch {
    return undefined
  }
}
