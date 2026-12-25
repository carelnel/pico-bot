import { createHash } from 'node:crypto'
import type { Settings, SettingsSection, RobotOverrides } from '../../shared/settings'
import { awayAddress, defaultSettings, faceLook, inSpan, secretFields, settingsSchema, settingsSections } from '../../shared/settings'
import { clockPalette, validTimeZone, zonedDate } from '../../shared/clock'
import { faceTheme, retiredThemes } from '../../shared/face'
import { allChestAnimations, frameBytes } from '../../shared/chest'
import { WAKE_PORT } from '../../shared/wake'
import { robotButtons } from '../../shared/buttons'
import { seasonFor } from '../../shared/seasons'
import { kvGet, now, parseJson, useDb } from './db'
import { doorIdentity, doorPort } from './cert'
import { buildShow } from '../../shared/demo'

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
    out[section] = parsed.success ? parsed.data : salvage(section, saved[section] ?? {})
  }
  return out as Settings
}

/**
 * A saved section that no longer fits (a newer version is stricter about one value, a backup from
 * elsewhere, a hand-edited database): everything that is still good is kept, and only the values
 * that don't fit go back to their defaults. Without this one bad value would reset the whole section.
 */
function salvage(section: SettingsSection, saved: Record<string, unknown>): unknown {
  const schema = settingsSchema.shape[section]
  let good: Record<string, unknown> = { ...defaultSettings[section] }
  for (const [key, value] of Object.entries(saved)) {
    if (!(key in good)) continue
    const tried = schema.safeParse({ ...good, [key]: value })
    if (tried.success) good = tried.data as Record<string, unknown>
  }
  return good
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

/**
 * What a robot needs to know to look and behave right. Sent when its version changes, which is also
 * how night mode dims it and mute silences its own beeps: the settings it gets simply change.
 * `live` is what is going on right now (a focus session shows on the chest).
 */
export function robotConfig(overrides: RobotOverrides, settings = getSettings(), live: { focus?: boolean; idleExpression?: string; idleAnimation?: string; faceTheme?: string; bright?: number; special?: string; demo?: boolean } = {}) {
  const { face, chest, voice, motion, ai, wake, clock, startup, sound, presence, away, demo } = settings
  // What the quirks add for now (a mood on its face, a party theme) gives way to anything set for this robot by hand.
  const look = faceLook(face, live.faceTheme && !overrides.faceTheme ? { ...overrides, faceTheme: live.faceTheme } : overrides)
  const night = sound.quietEnabled && inSpan(zonedDate(validTimeZone(clock.timeZone)), sound.quietFrom, sound.quietTo)
  // In a demo it is shown at its best: bright enough for an office, and awake for as long as people are looking.
  const showing = Boolean(live.demo)
  const awake = showing && demo.keepAwake
  const full = showing && demo.bright
  const dim = !full && night && sound.quietDim ? sound.quietBrightness / 100 : 1
  const quiet = sound.muted || sound.mode === 'visual' || sound.mode === 'dnd' || (night && (sound.quietMode === 'visual' || sound.quietMode === 'dnd'))
  // Soft alerts are turned down on the server, one by one; answers to you stay at the usual volume.
  const volume = sound.muted ? 0 : voice.volume
  const clockFace = overrides.clockFace ?? clock.face
  const colors = Object.fromEntries(allChestAnimations(chest.custom).map((a) => [a.key, chest.colors[a.key] ?? a.color]))
  // Drawn animations travel in the config: each frame as 8 row bytes, like chest_frames.py.
  const custom = Object.fromEntries(chest.custom.map((c) => [c.key, { frames: c.frames.map(frameBytes), ms: c.frameMs }]))
  // A seasonal look (snow, hearts, bats): the one chosen, or today's own when it follows the calendar.
  const today = zonedDate(validTimeZone(clock.timeZone))
  const season = seasonFor(face.seasonal, today.getMonth() + 1, today.getDate(), live.special) ?? ''
  const config = {
    name: ai.robotName,
    pollMs: POLL_MS,
    face: { ...face, ...look, season, brightness: full ? 100 : live.bright ?? Math.max(3, Math.round(face.brightness * dim)), sleepAfterMinutes: awake ? 0 : face.sleepAfterMinutes, idleExpression: overrides.idleExpression ?? live.idleExpression ?? face.idleExpression },
    clock: {
      enabled: clock.enabled && !awake,
      face: clockFace,
      afterMinutes: clock.afterMinutes,
      hour24: clock.hour24,
      showSeconds: clock.showSeconds,
      showDate: clock.showDate,
      whileAsleep: clock.whileAsleep,
      wakeOn: { touch: clock.wakeOnTouch, voice: clock.wakeOnVoice, command: clock.wakeOnCommand },
      colors: clockPalette(clockFace, clock.matchFace, look),
    },
    chest: { brightness: full ? Math.max(chest.brightness, 70) : live.bright ? Math.max(chest.brightness, Math.round(live.bright * 0.6)) : dim < 1 ? Math.max(1, Math.round(chest.brightness * dim)) : chest.brightness, idleAnimation: live.focus ? 'focus' : overrides.idleAnimation ?? (chest.idleAnimation === 'heartbeat' ? live.idleAnimation : undefined) ?? chest.idleAnimation, weatherTemp: chest.weatherTemp, rotate: chest.rotate, mirror: chest.mirror, serpentine: chest.serpentine, colors, custom },
    // `volume` is what it plays at now (0 when muted); `level` and `muted` are for a robot with a volume knob.
    voice: { volume, level: voice.volume, muted: sound.muted, recordSeconds: voice.recordSeconds },
    presence: { enabled: presence.enabled, awayMinutes: awake ? 0 : presence.awayMinutes, wake: presence.wake },
    motion,
    buttons: robotButtons(settings.buttons),
    startup: quiet ? { ...startup, chime: 'off' } : startup,
    wake: { enabled: wake.enabled, port: Number(process.env.WAKE_PORT) || WAKE_PORT, chime: wake.chime && !quiet },
    link: robotLink(away),
    // The show travels with the settings while a demo is on, so the robot can play it with nobody
    // to ask: started from its own button, on a hotspot that has dropped (firmware/show.py).
    demo: showing ? { on: true, score: buildShow({ acts: demo.acts, greeting: demo.greeting, message: demo.message, farewell: demo.farewell, clockFace }) } : { on: false },
  }
  const version = parseInt(createHash('sha1').update(JSON.stringify(config)).digest('hex').slice(0, 8), 16)
  return { ...config, version }
}

/**
 * The other ways in, for firmware 0.12 and later (older robots ignore it): the away address, and
 * the encrypted door at home with the one certificate to accept there. `ca` is only set when the
 * away address is signed by somebody other than Let's Encrypt (see server/utils/away.ts).
 */
export function robotLink(away: Settings['away']) {
  const url = away.enabled ? awayAddress(away.url) ?? '' : ''
  const extra = kvGet<{ url: string; der: string } | null>('away-ca', null)
  return {
    away: url,
    door: doorPort(),
    tls: away.homeTls,
    cert: away.homeTls ? doorIdentity().der : '',
    ca: url && extra?.url === url ? extra.der : '',
    wake: away.wake,
  }
}

/** The time zone robots' clocks and spoken times use (undefined: the server's own). */
export function timeZone(settings = getSettings()): string | undefined {
  return validTimeZone(settings.clock.timeZone)
}
