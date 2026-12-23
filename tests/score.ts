// Scores the test phrases (tests/phrases.ts) against the understanding code. Used by the test that
// guards the scores and by scripts/phrases.mjs, which prints them.
import type { CommandMatch } from '../shared/commands'
import { matchCommand } from '../shared/commands'
import type { LastCommand } from '../shared/understand'
import { understand } from '../shared/understand'
import type { Phrase } from './phrases'
import { followUps, groups } from './phrases'

const names = ['Pico', 'Grumble', 'Moss', 'Nova', 'Reginald', 'Sparky']
/** A fixed moment (a Wednesday morning), so "tomorrow" and "at three" mean the same on every run. */
export const now = new Date(2026, 11, 23, 10, 0)
const options = { robotName: 'Pico', personalityNames: names, now }

export interface Score {
  group: string
  right: number
  of: number
  wrong: string[]
}

type Matcher = (heard: string, last: LastCommand | null) => CommandMatch[] | null
/** The understanding the robot uses now. */
export const current: Matcher = (heard, last) => understand(heard, { ...options, last })?.matches ?? null
/** The fixed phrases alone, without respelling, splitting or follow-ups: what it had before, to compare with. */
export const before: Matcher = (heard) => {
  const m = matchCommand(heard, 'Pico', names, now)
  return m ? [m] : null
}

const keyOf = (matches: CommandMatch[] | null) => (matches ? matches.map((m) => m.key).join('+') : 'ai')

function scoreList(group: string, list: readonly Phrase[], matcher: Matcher): Score {
  const wrong: string[] = []
  for (const [heard, expect] of list) {
    const got = keyOf(matcher(heard, null))
    if (got !== expect) wrong.push(`"${heard}" gave ${got}, wanted ${expect}`)
  }
  return { group, right: list.length - wrong.length, of: list.length, wrong }
}

/** Follow-ups are scored on every turn after the first of each little conversation. */
function scoreFollowUps(matcher: Matcher): Score {
  const wrong: string[] = []
  let of = 0
  for (const turns of followUps) {
    let last: LastCommand | null = null
    turns.forEach(([heard, expect], i) => {
      const matches = matcher(heard, last)
      const got = keyOf(matches)
      if (i > 0) {
        of += 1
        if (got !== expect) wrong.push(`after "${turns[i - 1]![0]}": "${heard}" gave ${got}, wanted ${expect}`)
      }
      const m = matches?.at(-1)
      last = m ? { match: m, at: now.getTime(), result: m.result } : null
    })
  }
  return { group: 'followUps', right: of - wrong.length, of, wrong }
}

export function scoreAll(matcher: Matcher = current): Score[] {
  return [...Object.entries(groups).map(([group, list]) => scoreList(group, list, matcher)), scoreFollowUps(matcher)]
}
