import { createHash } from 'node:crypto'
import type { Settings, SettingsSection } from '../../shared/settings'
import type { HouseSettings, RobotSection, RobotSettings } from '../../shared/robotSettings'
import { isRobotSection, splitPatch, withRobot } from '../../shared/robotSettings'
import { awayAddress, defaultSettings, faceLook, inSpan, secretFields, settingsSchema, settingsSections } from '../../shared/settings'
import { clockPalette, validTimeZone, zonedDate } from '../../shared/clock'
import { faceTheme, retiredThemes } from '../../shared/face'
import { allChestAnimations, frameBytes } from '../../shared/chest'
import { WAKE_PORT } from '../../shared/wake'
import { robotButtons } from '../../shared/buttons'
import { seasonFor } from '../../shared/seasons'
import { robotTones } from '../../shared/tones'
import { kvGet, now, parseJson, useDb } from './db'
import { doorIdentity, doorPort } from './cert'
import { remember } from './changes'
import { buildShow } from '../../shared/demo'
import { VIRTUAL_NAME } from '../../shared/protocol'

/**
 * What the house shares: your calendar, your keys, your lists of things. A face, a voice or a wake
 * word is not in here (the type says so): those belong to a robot, see `settingsFor`.
 */
export const getSettings = (): HouseSettings => baseSettings()

/**
 * Every section, with the defaults filling in anything never saved (or added in a later version).
 * For what belongs to a robot, these are the values it starts with, until something is changed for it.
 */
export function baseSettings(): Settings {
  const rows = useDb().prepare('SELECT section, value FROM settings').all() as { section: string; value: string }[]
  const saved = Object.fromEntries(rows.map((r) => [r.section, parseJson<Record<string, unknown>>(r.value, {})]))
  const out = {} as Record<string, unknown>
  // A face saved in a theme that was taken out (Toon, 0.3) goes back to Classic, in Classic's colours.
  const savedFace = saved.face as Record<string, unknown> | undefined
  if (savedFace && retiredThemes.includes(String(savedFace.theme))) {
    const t = faceTheme('classic')
    Object.assign(savedFace, { theme: t.key, eyeColor: t.eyeColor, backgroundColor: t.backgroundColor, accentColor: t.accentColor })
  }
  // Until 0.18 the briefing was three switches in a fixed order: what was off then stays off.
  const savedDay = saved.day
  if (savedDay && !savedDay.briefingWeekdays && ['Weather', 'Calendar', 'Reminders'].some((k) => savedDay[`briefing${k}`] === false)) {
    savedDay.briefingWeekdays = defaultSettings.day.briefingWeekdays.map((p) => ({ ...p, on: p.on && savedDay[`briefing${p.key.replace(/^./, (c) => c.toUpperCase())}`] !== false }))
    savedDay.briefingWeekends = savedDay.briefingWeekdays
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

// --- one robot's own settings ------------------------------------------------------------------------

/** A name nobody chose: the one a robot gets when it is paired without one, and the virtual robot's. */
const unnamed = (name: string) => /^Pico-Bot \S{4}$/.test(name) || name === VIRTUAL_NAME

/**
 * What is set for this robot alone. Its name is there too: a robot answers to the name it has in the
 * portal, unless nobody ever gave it one.
 */
function ownSettings(rows: { section: string; value: string }[], name: string | undefined): RobotSettings {
  const own = Object.fromEntries(rows.filter((r) => isRobotSection(r.section)).map((r) => [r.section, parseJson<Record<string, unknown>>(r.value, {})])) as RobotSettings
  if (name && !unnamed(name)) own.ai = { ...own.ai, robotName: name.slice(0, 40) }
  return own
}

export function robotSettings(robotId: string): RobotSettings {
  const rows = useDb().prepare('SELECT section, value FROM robot_settings WHERE robot_id = ?').all(robotId) as { section: string; value: string }[]
  const robot = useDb().prepare('SELECT name FROM robots WHERE id = ?').get(robotId) as { name: string } | undefined
  return ownSettings(rows, robot?.name)
}

/** Everything that holds for one robot: the shared settings and its own. Without a robot: what a new one would start with. */
export function settingsFor(robotId: string | null | undefined): Settings {
  const base = baseSettings()
  return robotId ? withRobot(base, robotSettings(robotId)) : base
}

/** Real robots first, the one you have had longest at the front: that is the one the portal starts with. */
function pairedIds(): string[] {
  return (useDb().prepare("SELECT id FROM robots WHERE status = 'paired' ORDER BY COALESCE(board, '') = 'virtual', paired_at, id").all() as { id: string }[]).map((r) => r.id)
}

/** Is this so for any robot? (Is a voice in use, is a wake word on.) */
export function anyRobot(test: (settings: Settings) => boolean): boolean {
  const ids = pairedIds()
  return ids.length ? ids.some((id) => test(settingsFor(id))) : test(baseSettings())
}

/** What isn't copied to another robot: what is going on right now, and how this one happens to be built. */
const stays: { [S in RobotSection]?: string[] } = { ai: ['robotName'], sound: ['mode', 'modeUntil', 'muted'], chest: ['driver', 'rotate', 'mirror', 'serpentine'], motion: ['armRest', 'armUp'], voice: ['micShift'] }

/** Copies whole parts of one robot's settings to another: from then on they are the other one's own. With `keys`, only those values. */
export function copySettings(from: string | null, to: string, sections: readonly RobotSection[], keys?: readonly string[]): void {
  const source = settingsFor(from)
  for (const section of sections) {
    const { own } = splitPatch(section, source[section] as Record<string, unknown>)
    const taken = Object.entries(own).filter(([key]) => !stays[section]?.includes(key) && (!keys || keys.includes(key)))
    saveOwn(to, section, Object.fromEntries(taken))
  }
}

function saveOwn(robotId: string, section: RobotSection, values: Record<string, unknown>): void {
  if (!Object.keys(values).length) return
  const row = useDb().prepare('SELECT value FROM robot_settings WHERE robot_id = ? AND section = ?').get(robotId, section) as { value: string } | undefined
  useDb()
    .prepare('INSERT INTO robot_settings (robot_id, section, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(robot_id, section) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .run(robotId, section, JSON.stringify({ ...parseJson<Record<string, unknown>>(row?.value, {}), ...values }), now())
}

type Public = Settings & { secretsSet: Record<string, boolean>; serverTimeZone: string; robots: Record<string, RobotSettings> }

/** Settings as the browser sees them: secrets become "set" or "" and never leave the server. With each robot's own values beside them. */
export function publicSettings(): Public {
  const copy = structuredClone(baseSettings()) as Public
  copy.secretsSet = {}
  copy.serverTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  copy.robots = Object.fromEntries(pairedIds().map((id) => [id, robotSettings(id)]))
  for (const [section, keys] of Object.entries(secretFields)) {
    for (const key of keys) {
      const bag = copy[section as SettingsSection] as Record<string, unknown>
      copy.secretsSet[`${section}.${key}`] = Boolean(bag[key])
      bag[key] = ''
    }
  }
  return copy
}

/**
 * Saves part of a section. A secret sent empty keeps the one already saved; null clears it.
 *
 * With a robot, what belongs to a robot is saved for that one alone, and the rest for the house.
 * Without one, it holds for every robot: what they had of their own for these values goes.
 */
export function updateSection(section: SettingsSection, patch: Record<string, unknown>, robotId?: string | null): HouseSettings {
  return remember(() => saveSection(section, patch, robotId))
}

function saveSection(section: SettingsSection, patch: Record<string, unknown>, robotId?: string | null): HouseSettings {
  if (!settingsSections.includes(section)) throw createError({ statusCode: 404, statusMessage: `There is no "${section}" settings section.` })
  const current = settingsFor(robotId)[section] as Record<string, unknown>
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
  const asked = Object.fromEntries(Object.entries(parsed.data as Record<string, unknown>).filter(([key]) => key in patch))
  const { own, shared } = splitPatch(section, asked)
  if (robotId && isRobotSection(section)) {
    if ('robotName' in own) {
      if (own.robotName !== current.robotName) useDb().prepare('UPDATE robots SET name = ? WHERE id = ?').run(own.robotName as string, robotId)
      delete own.robotName
    }
    saveOwn(robotId, section, own)
    if (Object.keys(shared).length) saveBase(section, shared)
  } else {
    saveBase(section, asked)
    if (isRobotSection(section)) forgetOwn(section, Object.keys(own))
  }
  return getSettings()
}

/** Changes the starting point itself and nothing else: robots that have a value of their own keep it. */
export const updateBase = (section: SettingsSection, values: Record<string, unknown>): void => saveBase(section, values)

function saveBase(section: SettingsSection, values: Record<string, unknown>): void {
  useDb()
    .prepare('INSERT INTO settings (section, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(section) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .run(section, JSON.stringify({ ...baseSettings()[section], ...values }), now())
}

/** Every robot follows the starting point again for these values. */
function forgetOwn(section: RobotSection, keys: string[]): void {
  const rows = useDb().prepare('SELECT robot_id, value FROM robot_settings WHERE section = ?').all(section) as { robot_id: string; value: string }[]
  for (const row of rows) {
    const left = Object.fromEntries(Object.entries(parseJson<Record<string, unknown>>(row.value, {})).filter(([key]) => !keys.includes(key)))
    useDb().prepare('UPDATE robot_settings SET value = ?, updated_at = ? WHERE robot_id = ? AND section = ?').run(JSON.stringify(left), now(), row.robot_id, section)
  }
}

/** How often a robot checks in, in milliseconds. */
export const POLL_MS = 2000

/**
 * What a robot needs to know to look and behave right. Sent when its version changes, which is also
 * how night mode dims it and mute silences its own beeps: the settings it gets simply change.
 * `live` is what is going on right now (a focus session shows on the chest).
 */
export function robotConfig(settings: Settings, live: { focus?: boolean; idleExpression?: string; idleAnimation?: string; faceTheme?: string; bright?: number; special?: string; demo?: boolean; converses?: boolean } = {}) {
  const { face, chest, voice, motion, ai, wake, clock, startup, sound, presence, away, demo } = settings
  const look = faceLook(face, live.faceTheme)
  const night = sound.quietEnabled && inSpan(zonedDate(validTimeZone(clock.timeZone)), sound.quietFrom, sound.quietTo)
  // In a demo it is shown at its best: bright enough for an office, and awake for as long as people are looking.
  const showing = Boolean(live.demo)
  const awake = showing && demo.keepAwake
  const full = showing && demo.bright
  const dim = !full && night && sound.quietDim ? sound.quietBrightness / 100 : 1
  const quiet = sound.muted || sound.mode === 'visual' || sound.mode === 'dnd' || (night && (sound.quietMode === 'visual' || sound.quietMode === 'dnd'))
  // Soft alerts are turned down on the server, one by one; answers to you stay at the usual volume.
  const volume = sound.muted ? 0 : voice.volume
  const clockFace = clock.face
  const colors = Object.fromEntries(allChestAnimations(chest.custom).map((a) => [a.key, chest.colors[a.key] ?? a.color]))
  // Drawn animations travel in the config: each frame as 8 row bytes, like chest_frames.py.
  const custom = Object.fromEntries(chest.custom.map((c) => [c.key, { frames: c.frames.map(frameBytes), ms: c.frameMs }]))
  // A seasonal look (snow, hearts, bats): the one chosen, or today's own when it follows the calendar.
  const today = zonedDate(validTimeZone(clock.timeZone))
  const season = seasonFor(face.seasonal, today.getMonth() + 1, today.getDate(), live.special) ?? ''
  const config = {
    name: ai.robotName,
    pollMs: POLL_MS,
    face: { ...face, ...look, season, brightness: full ? 100 : live.bright ?? Math.max(3, Math.round(face.brightness * dim)), sleepAfterMinutes: awake ? 0 : face.sleepAfterMinutes, idleExpression: live.idleExpression ?? face.idleExpression },
    clock: {
      enabled: clock.enabled && !awake,
      face: clockFace,
      afterMinutes: clock.afterMinutes,
      hour24: clock.hour24,
      showSeconds: clock.showSeconds,
      showDate: clock.showDate,
      whileAsleep: clock.whileAsleep,
      wakeOn: { touch: clock.wakeOnTouch, voice: clock.wakeOnVoice, command: clock.wakeOnCommand },
      colors: clockPalette(clockFace, clock.matchFace, look, clock.own),
      own: { ...clock.own, colors: clockPalette('own', clock.matchFace, look, clock.own) },
    },
    chest: { brightness: full ? Math.max(chest.brightness, 70) : live.bright ? Math.max(chest.brightness, Math.round(live.bright * 0.6)) : dim < 1 ? Math.max(1, Math.round(chest.brightness * dim)) : chest.brightness, idleAnimation: live.focus ? 'focus' : (chest.idleAnimation === 'heartbeat' ? live.idleAnimation : undefined) ?? chest.idleAnimation, weatherTemp: chest.weatherTemp, rotate: chest.rotate, mirror: chest.mirror, serpentine: chest.serpentine, colors, custom },
    // `volume` is what it plays at now (0 when muted); `level` and `muted` are for a robot with a volume knob.
    voice: { volume, level: voice.volume, muted: sound.muted, recordSeconds: voice.recordSeconds, listenSeconds: voice.listenSeconds, micShift: voice.micShift ?? 0 },
    // The sounds for starting and stopping to listen, note by note.
    tones: robotTones(voice.tones, quiet),
    presence: { enabled: presence.enabled, awayMinutes: awake ? 0 : presence.awayMinutes, wake: presence.wake },
    motion,
    buttons: robotButtons(settings.buttons, live.converses),
    startup: quiet ? { ...startup, chime: 'off' } : startup,
    wake: { enabled: wake.enabled, port: Number(process.env.WAKE_PORT) || WAKE_PORT, chime: wake.chime && !quiet },
    link: robotLink(away),
    // The show travels with the settings while a demo is on, so the robot can play it with nobody
    // to ask: started from its own button, on a hotspot that has dropped (firmware/show.py).
    demo: showing ? { on: true, score: buildShow({ acts: demo.acts, greeting: demo.greeting, message: demo.message, farewell: demo.farewell, picture: demo.picture, clockFace }) } : { on: false },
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
export function timeZone(settings: HouseSettings = getSettings()): string | undefined {
  return validTimeZone(settings.clock.timeZone)
}
