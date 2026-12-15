import { createHash } from 'node:crypto'
import type { Settings, SettingsSection, RobotOverrides } from '../../shared/settings'
import { defaultSettings, faceLook, secretFields, settingsSchema, settingsSections } from '../../shared/settings'
import { clockPalette, validTimeZone } from '../../shared/clock'
import { faceTheme, retiredThemes } from '../../shared/face'
import { allChestAnimations, frameBytes } from '../../shared/chest'
import { WAKE_PORT } from '../../shared/wake'
import { now, parseJson, useDb } from './db'

/** Every section, with the defaults filling in anything never saved (or added in a later version). */
export function getSettings(): Settings {
  const rows = useDb().prepare('SELECT section, value FROM settings').all() as { section: string; value: string }[]
  const saved = Object.fromEntries(rows.map((r) => [r.section, parseJson<Record<string, unknown>>(r.value, {})]))
  const out = {} as Record<string, unknown>
  // A face saved in a theme that was taken out (Toon, 0.3) goes back to Classic, in Classic's colours.
  const savedFace = saved.face as Record<string, unknown> | undefined
  if (savedFace && retiredThemes.includes(String(savedFace.theme))) {
    const t = faceTheme('classic')
    Object.assign(savedFace, { theme: t.key, eyeColor: t.eyeColor, backgroundColor: t.backgroundColor, accentColor: t.accentColor })
  }
  for (const section of settingsSections) {
    const merged = { ...defaultSettings[section], ...(saved[section] ?? {}) }
    const parsed = settingsSchema.shape[section].safeParse(merged)
    out[section] = parsed.success ? parsed.data : defaultSettings[section]
  }
  return out as Settings
}

/** Settings as the browser sees them: secrets become "set" or "" and never leave the server. */
export function publicSettings(settings = getSettings()): Settings & { secretsSet: Record<string, boolean>; serverTimeZone: string } {
  const copy = structuredClone(settings) as Settings & { secretsSet: Record<string, boolean>; serverTimeZone: string }
  copy.secretsSet = {}
  copy.serverTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  for (const [section, keys] of Object.entries(secretFields)) {
    for (const key of keys) {
      const bag = copy[section as SettingsSection] as Record<string, unknown>
      copy.secretsSet[`${section}.${key}`] = Boolean(bag[key])
      bag[key] = ''
    }
  }
  return copy
}

/** Saves part of a section. A secret sent empty keeps the one already saved; null clears it. */
export function updateSection(section: SettingsSection, patch: Record<string, unknown>): Settings {
  if (!settingsSections.includes(section)) throw createError({ statusCode: 404, statusMessage: `There is no "${section}" settings section.` })
  const current = getSettings()[section] as Record<string, unknown>
  const next = { ...current, ...patch }
  for (const key of secretFields[section] ?? []) {
    if (patch[key] === '' || patch[key] === undefined) next[key] = current[key]
    if (patch[key] === null) next[key] = ''
  }
  const parsed = settingsSchema.shape[section].safeParse(next)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw createError({ statusCode: 400, statusMessage: `${issue?.path.join('.') || section}: ${issue?.message ?? 'not valid'}` })
  }
  useDb()
    .prepare('INSERT INTO settings (section, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(section) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .run(section, JSON.stringify(parsed.data), now())
  return getSettings()
}

/** How often a robot checks in, in milliseconds. */
export const POLL_MS = 2000

/** What a robot needs to know to look and behave right. Sent when its version changes. */
export function robotConfig(overrides: RobotOverrides, settings = getSettings()) {
  const { face, chest, voice, motion, ai, wake, clock, startup } = settings
  const look = faceLook(face, overrides)
  const clockFace = overrides.clockFace ?? clock.face
  const colors = Object.fromEntries(allChestAnimations(chest.custom).map((a) => [a.key, chest.colors[a.key] ?? a.color]))
  // Drawn animations travel in the config: each frame as 8 row bytes, like chest_frames.py.
  const custom = Object.fromEntries(chest.custom.map((c) => [c.key, { frames: c.frames.map(frameBytes), ms: c.frameMs }]))
  const config = {
    name: ai.robotName,
    pollMs: POLL_MS,
    face: { ...face, ...look, idleExpression: overrides.idleExpression ?? face.idleExpression },
    clock: {
      enabled: clock.enabled,
      face: clockFace,
      afterMinutes: clock.afterMinutes,
      hour24: clock.hour24,
      showSeconds: clock.showSeconds,
      showDate: clock.showDate,
      whileAsleep: clock.whileAsleep,
      wakeOn: { touch: clock.wakeOnTouch, voice: clock.wakeOnVoice, command: clock.wakeOnCommand },
      colors: clockPalette(clockFace, clock.matchFace, look),
    },
    chest: { brightness: chest.brightness, idleAnimation: overrides.idleAnimation ?? chest.idleAnimation, weatherTemp: chest.weatherTemp, rotate: chest.rotate, mirror: chest.mirror, serpentine: chest.serpentine, colors, custom },
    voice: { volume: voice.volume, recordSeconds: voice.recordSeconds },
    motion,
    startup,
    wake: { enabled: wake.enabled, port: Number(process.env.WAKE_PORT) || WAKE_PORT, chime: wake.chime },
  }
  const version = parseInt(createHash('sha1').update(JSON.stringify(config)).digest('hex').slice(0, 8), 16)
  return { ...config, version }
}

/** The time zone robots' clocks and spoken times use (undefined: the server's own). */
export function timeZone(settings = getSettings()): string | undefined {
  return validTimeZone(settings.clock.timeZone)
}
