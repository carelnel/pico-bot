// Which parts a robot found when it last looked (firmware/probe.py), kept until it looks again.
import type { FoundPart, FoundParts, PartKey } from '../../shared/connected'
import { kvGet, kvSet, now } from './db'

const key = (robotId: string) => `connected:${robotId}`
export const foundParts = (robotId: string) => kvGet<FoundParts | null>(key(robotId), null)

export function setFoundParts(robotId: string, parts: FoundPart[], pins: Record<string, number>): void {
  // The chest lights somebody saw working don't have to be looked at again each time. What did not
  // work does: that is what a new look is for.
  const seen = Object.fromEntries(Object.entries(foundParts(robotId)?.seen ?? {}).filter(([, s]) => s.works))
  kvSet(key(robotId), { at: now(), parts, pins, seen } satisfies FoundParts)
}

export function setSeen(robotId: string, part: PartKey, works: boolean): FoundParts | null {
  const f = foundParts(robotId)
  if (!f) return null
  const next = { ...f, seen: { ...f.seen, [part]: { works, at: now() } } }
  kvSet(key(robotId), next)
  return next
}
