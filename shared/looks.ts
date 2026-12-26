// Whole looks: a robot's face, chest and clock kept together under a name ("Work", "Evening"), so it
// changes in one go: with a tap, by asking for it, or by itself at a time of day.
//
// A look holds what you see, and nothing about how the robot is built (which matrix it has, which way
// up it sits, the colour of its body) or how it behaves (when it dozes off, the 24-hour clock).
import { z } from 'zod'
import type { Settings } from './settings'

export const lookKeys = {
  face: ['theme', 'eyeColor', 'backgroundColor', 'accentColor', 'idleExpression', 'steadyEyes', 'eyeSize', 'eyeSpacing', 'eyeRoundness', 'thinkingStyle', 'neuralColor', 'brightness', 'talkingMouth', 'seasonal'],
  chest: ['idleAnimation', 'weatherTemp', 'brightness', 'colors'],
  clock: ['enabled', 'face', 'own', 'showSeconds', 'showDate', 'matchFace', 'whileAsleep'],
} as const satisfies { [S in 'face' | 'chest' | 'clock']: readonly (keyof Settings[S])[] }

export type LookSection = keyof typeof lookKeys
export const lookSections = Object.keys(lookKeys) as LookSection[]
type LookPart<S extends LookSection> = Pick<Settings[S], Extract<(typeof lookKeys)[S][number], keyof Settings[S]>>

export type LookValues = { [S in LookSection]: LookPart<S> }
export interface Look extends LookValues {
  id: string
  name: string
  createdAt: string
}

export const MAX_LOOKS = 20
export const lookIdPattern = /^[0-9a-f]{8}$/
export const lookName = z.string().trim().min(1, 'A look needs a name').max(24, 'A name of at most 24 letters')

/** What a robot looks like right now, as far as a look is concerned. */
export function lookOf(settings: Pick<Settings, LookSection>): LookValues {
  const part = (section: LookSection) => Object.fromEntries((lookKeys[section] as readonly string[]).map((key) => [key, (settings[section] as Record<string, unknown>)[key]]))
  return structuredClone({ face: part('face'), chest: part('chest'), clock: part('clock') }) as unknown as LookValues
}

/** The same whatever order the values were saved in. */
const plain = (value: unknown): string => JSON.stringify(value, (_key, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v))

/** Is it wearing this look? (Changed by hand since: no.) A value from before this version is left out of it. */
export function wears(settings: Pick<Settings, LookSection>, look: LookValues): boolean {
  const now = lookOf(settings)
  return lookSections.every((section) =>
    Object.entries(look[section]).every(([key, value]) => !(key in now[section]) || plain((now[section] as Record<string, unknown>)[key]) === plain(value)),
  )
}

const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The look meant by "my evening look": its name, or a part of it that fits only one. */
export function findLook<T extends { name: string }>(looks: T[], said: string): T | null {
  const w = words(said)
  if (!w) return null
  const same = looks.find((l) => words(l.name) === w)
  if (same) return same
  const near = looks.filter((l) => ` ${words(l.name)} `.includes(` ${w} `) || ` ${w} `.includes(` ${words(l.name)} `))
  return near.length === 1 ? near[0]! : null
}

// --- by itself, at a time of day ---------------------------------------------------------------------

export const planDays = [
  { key: 'every', label: 'Every day', on: [0, 1, 2, 3, 4, 5, 6] },
  { key: 'weekdays', label: 'Weekdays', on: [1, 2, 3, 4, 5] },
  { key: 'weekend', label: 'Weekend', on: [0, 6] },
] as const

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time like 07:30')
export const looksSettings = z.object({
  /** When this robot changes its look by itself. In between it keeps whatever it has. */
  plan: z.array(z.object({ at: hhmm, days: z.enum(planDays.map((d) => d.key) as [(typeof planDays)[number]['key'], ...(typeof planDays)[number]['key'][]]), look: z.string().regex(lookIdPattern) })).max(12),
})
export type LookPlan = z.infer<typeof looksSettings>['plan']

/**
 * The change that came last: which look it should have got, and when that was. `wall` is a date whose
 * own hours are the ones on the wall. Two at the same time: the later line in the list wins.
 */
export function lastChange(plan: LookPlan, wall: Date): { slot: string; look: string } | null {
  const minutes = wall.getHours() * 60 + wall.getMinutes()
  for (let back = 0; back <= 7; back++) {
    const day = new Date(wall.getFullYear(), wall.getMonth(), wall.getDate() - back)
    let best: LookPlan[number] | null = null
    for (const p of plan) {
      const [h, m] = p.at.split(':').map(Number)
      if (back === 0 && h! * 60 + m! > minutes) continue
      if (!(planDays.find((d) => d.key === p.days)!.on as readonly number[]).includes(day.getDay())) continue
      if (!best || p.at >= best.at) best = p
    }
    if (best) return { slot: `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()} ${best.at}`, look: best.look }
  }
  return null
}
