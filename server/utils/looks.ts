// Whole looks (shared/looks.ts): a library for the whole house, worn by one robot at a time or all of
// them. Wearing one simply saves its values as that robot's own settings, so everything that shows a
// robot (the robot itself, the previews, a backup) needs to know nothing about looks.
import { randomBytes } from 'node:crypto'
import type { Look, LookSection } from '../../shared/looks'
import { lastChange, lookKeys, lookOf, lookSections, MAX_LOOKS, wears } from '../../shared/looks'
import { settingsSchema } from '../../shared/settings'
import { zonedDate } from '../../shared/clock'
import { remember, unlisted } from './changes'
import { kvGet, kvSet, now, useDb } from './db'
import { demoForId } from './demo'
import { settingsFor, timeZone, updateSection } from './settings'

export const listLooks = (): Look[] => kvGet<Look[]>('looks', [])

const free = (looks: Look[], name: string, id?: string) => {
  if (looks.some((l) => l.id !== id && l.name.toLowerCase() === name.toLowerCase())) throw createError({ statusCode: 409, statusMessage: `There is a look called ${name} already.` })
}

/** Keeps what a robot looks like now, as a new look, or over the one with this id. */
export function saveLook(robotId: string | null, name: string, id?: string): Look {
  const looks = listLooks()
  const old = looks.find((l) => l.id === id)
  if (id && !old) throw createError({ statusCode: 404, statusMessage: 'That look is not there any more.' })
  if (!old && looks.length >= MAX_LOOKS) throw createError({ statusCode: 409, statusMessage: `There is room for ${MAX_LOOKS} looks. Delete one first.` })
  free(looks, name, id)
  const look: Look = { id: old?.id ?? randomBytes(4).toString('hex'), name, createdAt: old?.createdAt ?? now(), ...lookOf(settingsFor(robotId)) }
  kvSet('looks', old ? looks.map((l) => (l.id === old.id ? look : l)) : [...looks, look])
  return look
}

export function renameLook(id: string, name: string): Look {
  const looks = listLooks()
  const look = looks.find((l) => l.id === id)
  if (!look) throw createError({ statusCode: 404, statusMessage: 'That look is not there any more.' })
  free(looks, name, id)
  look.name = name
  kvSet('looks', looks)
  return look
}

/** (A change planned for a look that is gone is passed over, and the portal says so.) */
export const removeLook = (id: string): void => kvSet('looks', listLooks().filter((l) => l.id !== id))

/** Puts a look on a robot, or on all of them. What this version doesn't know (a theme that was taken out) stays as it was. */
export function wearLook(look: Look, robotId: string | null): void {
  // One change to undo, not one for each page it touches.
  remember(() => putOn(look, robotId), { what: `Changed to the look “${look.name}”` })
}

function putOn(look: Look, robotId: string | null): void {
  const current = settingsFor(robotId)
  for (const section of lookSections as LookSection[]) {
    const schema = settingsSchema.shape[section]
    let next = { ...current[section] } as Record<string, unknown>
    const patch: Record<string, unknown> = {}
    for (const key of lookKeys[section] as readonly string[]) {
      if (!(key in look[section])) continue
      const value = (look[section] as Record<string, unknown>)[key]
      const tried = schema.safeParse({ ...next, [key]: value })
      if (!tried.success) continue
      next = tried.data as Record<string, unknown>
      patch[key] = value
    }
    updateSection(section, patch, robotId)
  }
}

/** The one after what it wears now, for "change your look" and a button. */
export function nextLook(robotId: string | null): Look | null {
  const looks = listLooks()
  const settings = settingsFor(robotId)
  return looks[(looks.findIndex((l) => wears(settings, l)) + 1) % looks.length] ?? null
}

/**
 * Looks that change by themselves. What was done last is remembered per robot, so a change that came
 * while the server was off is still made, and one you made by hand afterwards is left alone until the
 * next. A plan that was just written only counts from its next time on.
 */
export function tickLooks(): void {
  const done = kvGet<Record<string, { plan: string; slot: string }>>('looks-changed', {})
  let changed = false
  const ids = (useDb().prepare("SELECT id FROM robots WHERE status = 'paired'").all() as { id: string }[]).map((r) => r.id)
  for (const id of ids) {
    const { plan } = settingsFor(id).looks
    if (!plan.length && !done[id]) continue
    const written = JSON.stringify(plan)
    const last = lastChange(plan, zonedDate(timeZone()))
    const slot = last?.slot ?? ''
    const before = done[id]
    if (before?.plan === written && before.slot === slot) continue
    if (before?.plan === written && last) {
      // Not in front of an audience: it changes once the demo is over.
      if (demoForId(id).on) continue
      const look = listLooks().find((l) => l.id === last.look)
      if (look) unlisted(() => wearLook(look, id))
    }
    done[id] = { plan: written, slot }
    changed = true
  }
  if (changed) kvSet('looks-changed', Object.fromEntries(Object.entries(done).filter(([id]) => ids.includes(id))))
}
