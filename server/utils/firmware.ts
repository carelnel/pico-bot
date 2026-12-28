// Builds the MicroPython files for one robot: the fixed firmware (firmware/ in this repository,
// carried inside the server) plus config.py with this person's Wi-Fi and server address, and
// chest_frames.py with the chest animations the portal shows.
import qrcode from 'qrcode-generator'
import { strToU8, zipSync } from 'fflate'
import { board as boardDef } from '../../shared/boards'
import type { FirmwareRequest } from '../../shared/boards'
import { restsHighByDefault } from '../../shared/buttons'
import { chestAnimations, frameBytes, SPEAKING_MS, speakingHeights } from '../../shared/chest'
import { eyeSize, faceGeometry, faceThemes, happyArch, PIXEL_EYE_BLOCK, PIXEL_MOUTH_BLOCK, pixelEyes, pixelMouths, pixelTalk, poses } from '../../shared/face'
import { eyeMoves, eyeNumbers, eyeStyles, lifeNumbers } from '../../shared/life'
import { armMoves, TALK_BEAT_GAP_MS, TALK_BEAT_LEVEL, talkBeats } from '../../shared/moves'
import type { ReactionStep } from '../../shared/reactions'
import { reactions } from '../../shared/reactions'
import { seasons } from '../../shared/seasons'
import { FONT, SEGMENTS, SKY } from '../../shared/clock'
import { WEATHER_ICON_MS, WEATHER_TEMP_MS, weatherWords } from '../../shared/weather'
import { CHIME_ATTACK_MS, CHIME_OCTAVE, chimes, startupRing, startupTimeline } from '../../shared/startup'
import { baseSettings, robotConfig } from './settings'
import { assetText } from './assetText'
import { rootsPy } from './roots'

export const FIRMWARE_VERSION = '0.24.0'

/** The order to copy them in does not matter; main.py starts the robot. */
export const firmwareFiles = ['main.py', 'picobot.py', 'net.py', 'gc9a01.py', 'face.py', 'life.py', 'decor.py', 'chest.py', 'audio.py', 'motion.py', 'touch.py', 'wake.py', 'clock.py', 'startup.py', 'setup.py', 'inputs.py', 'diag.py', 'ota.py', 'rescue.py', 'show.py', 'checkup.py', 'probe.py', 'speed.py', 'picture.py', 'playing.py', 'ticker.py', 'sketch.py']

const py = (value: unknown): string => {
  if (value === null || value === undefined) return 'None'
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(py).join(', ')}]`
  return `{${Object.entries(value as Record<string, unknown>).map(([k, v]) => `${JSON.stringify(k)}: ${py(v)}`).join(', ')}}`
}

export function configPy(req: FirmwareRequest): string {
  const b = boardDef(req.board)
  const defaults = robotConfig(baseSettings())
  // Only wires this board has: a form saved by an older portal may still name a pin that's gone (the
  // head servo, taken out in 0.4.2).
  const pins = { ...b.pins, ...Object.fromEntries(Object.entries(req.pins).filter(([k]) => k in b.pins)) }
  const lines = [
    '# Settings for this pico-bot, made by the Pico-Bot portal.',
    '# You can edit this file in Thonny; restart the board afterwards.',
    '# It holds your Wi-Fi password, so keep it to yourself.',
    '',
    `ROBOT_NAME = ${py(req.robotName)}`,
    `BOARD = ${py(req.board)}`,
    `FIRMWARE_VERSION = ${py(FIRMWARE_VERSION)}`,
    '',
    `WIFI_SSID = ${py(req.wifiSsid)}`,
    `WIFI_PASSWORD = ${py(req.wifiPassword)}`,
    '',
    '# Where the Pico-Bot server is. If it moves, the robot finds it again on the network by itself.',
    `SERVER_URL = ${py(req.serverUrl.replace(/\/$/, ''))}`,
    '',
    "# What is fitted: MATRIX is 'max7219', 'ws2812' or 'none'; TOUCH is 'none', 'pad' (TTP223) or 'cst816s'.",
    `MATRIX = ${py(req.matrix)}`,
    `AUDIO = ${py(req.audio)}`,
    `SERVOS = ${py(req.servos)}`,
    `TOUCH = ${py(req.touch)}`,
    '# A presence sensor (Ai-Thinker RD-04: OUT to presence_pin) and a volume knob (KY-040: CLK, DT, SW).',
    `PRESENCE = ${py(req.presence)}`,
    `KNOB = ${py(req.knob)}`,
    '# Three touch buttons (TTP223: I/O to btn_left, btn_center, btn_right), and which of them rest high instead of low.',
    `BUTTONS = ${py(req.buttons)}`,
    `BUTTONS_HIGH = ${py(req.buttonsHigh ?? restsHighByDefault(pins))}`,
    '',
    '# Which pin each wire goes to. -1 for talk_button means the board\'s own BOOT/BOOTSEL button.',
    'PINS = {',
    ...Object.entries(pins).map(([k, v]) => `    ${JSON.stringify(k)}: ${v},`),
    '}',
    '',
    '# The screen: SPI bus, speed, and orientation/colour order (0x08 = BGR; try 0x00 if red and blue are swapped).',
    `LCD_SPI_ID = ${b.lcdSpiId}`,
    'LCD_BAUD = 40_000_000',
    'LCD_MADCTL = 0x08',
    '',
    '# Microphone loudness: lower is louder (13 = loud, 16 = quiet).',
    'MIC_SHIFT = 14',
    '',
    '# How big the "thinking" neural network is drawn, in pixels (more memory = bigger).',
    `NEURAL_SIZE = ${b.neuralSize}`,
    '',
    '# Looks until the server sends the ones set in the portal.',
    `DEFAULTS = ${py({ face: defaults.face, chest: defaults.chest, voice: defaults.voice, motion: defaults.motion, startup: defaults.startup, buttons: defaults.buttons })}`,
    '',
  ]
  return lines.join('\n')
}

export function chestFramesPy(): string {
  const frames: string[] = []
  const ms: string[] = []
  const colors: string[] = []
  const once: string[] = []
  for (const a of chestAnimations) {
    const bytes = a.frames.map((f) => `b'${frameBytes(f).map((b) => `\\x${b.toString(16).padStart(2, '0')}`).join('')}'`)
    frames.push(`    ${JSON.stringify(a.key)}: (${bytes.join(', ')},),`)
    const t = Array.isArray(a.frameMs) ? a.frameMs : [a.frameMs]
    ms.push(`    ${JSON.stringify(a.key)}: (${t.join(', ')},),`)
    colors.push(`    ${JSON.stringify(a.key)}: ${JSON.stringify(a.color)},`)
    if (a.once) once.push(JSON.stringify(a.key))
  }
  return [
    '# Chest animations, written by the Pico-Bot portal from the same list its preview shows.',
    '# Each frame is 8 bytes, one per row from the top; the leftmost LED is the highest bit.',
    '',
    'FRAMES = {',
    ...frames,
    '}',
    '',
    'MS = {',
    ...ms,
    '}',
    '',
    'COLORS = {',
    ...colors,
    '}',
    '',
    `ONCE = (${once.join(', ')}${once.length === 1 ? ',' : ''})`,
    '',
    '# "Current weather": the icon plays this long, then the temperature shows this long.',
    `WEATHER_ICON_MS = ${WEATHER_ICON_MS}`,
    `WEATHER_TEMP_MS = ${WEATHER_TEMP_MS}`,
    '',
    '# While it really talks, the speaking bars are as tall as the voice is loud: the eight full heights of each step.',
    `SPEAK_BARS = (${speakingHeights.map((h) => `(${h.join(', ')})`).join(', ')})`,
    `SPEAK_MS = ${SPEAKING_MS}`,
    '',
  ].join('\n')
}

/** face_data.py: the expressions, face themes and pixel sprites, from the same data the preview draws. */
export function faceDataPy(): string {
  const g = faceGeometry
  const posePy = Object.fromEntries(
    Object.entries(poses).map(([k, p]) => [k, { left: p.left, right: p.right, mouth: p.mouth, extra: p.extra, cheeks: p.cheeks, gaze: p.gaze ?? null, blink: p.blink, motion: p.motion ?? null }]),
  )
  return [
    '# Face data, written by the Pico-Bot portal from the same list its preview draws.',
    '# POSES: what each expression does with the eyes, mouth and extras. EYE_SIZE: half width and height',
    '# of an open eye in each theme. The PIXEL_* sprites draw the Pixel theme (# = a block).',
    '',
    `GEOMETRY = ${py({ eye_y: g.eyeY, eye_dx: g.eyeDX, eye_box: [g.eyeBox.w, g.eyeBox.h], mouth: [g.mouth.x, g.mouth.y, g.mouth.w, g.mouth.h], extra: [g.extra.x, g.extra.y, g.extra.w, g.extra.h] })}`,
    '',
    'POSES = {',
    ...Object.entries(posePy).map(([k, v]) => `    ${JSON.stringify(k)}: ${py(v)},`),
    '}',
    '',
    `EYE_SIZE = ${py(Object.fromEntries(Object.entries(eyeSize).map(([k, v]) => [k, [v.rx, v.ry]])))}`,
    '',
    `THEME_MOUTHS = ${py(Object.fromEntries(faceThemes.map((t) => [t.key, t.mouths ?? {}])))}`,
    '',
    `PIXEL_EYE_BLOCK = ${PIXEL_EYE_BLOCK}`,
    `PIXEL_MOUTH_BLOCK = ${PIXEL_MOUTH_BLOCK}`,
    `PIXEL_EYES = ${py(pixelEyes)}`,
    `PIXEL_MOUTHS = ${py(pixelMouths)}`,
    `PIXEL_TALK = ${py(pixelTalk)}`,
    '',
    '# The happy eye\'s arch: half width, height, thickness, how far below the middle its feet stand.',
    `HAPPY = ${py([happyArch.rx, happyArch.ry, happyArch.t, happyArch.dy])}`,
    '',
    '# How the face moves (life.py). POSE_EYES: each expression\'s two eyes as whole numbers:',
    '# (shape, width, height, how far down, lid at the nose, lid at the outside).',
    `LIFE = ${py(lifeNumbers)}`,
    '# What a ring-shaped eye adds in each theme and how deep a full lid cuts, in 1024ths: (wider, taller, lid).',
    `EYE_STYLE = ${py(eyeStyles)}`,
    'POSE_EYES = {',
    ...Object.entries(poses).map(([k, p]) => `    ${JSON.stringify(k)}: (${[p.left, p.right].map((e) => `(${[JSON.stringify(e.shape), ...eyeNumbers(e)].join(', ')})`).join(', ')}),`),
    '}',
    '# Things the eyes do by themselves: (milliseconds, x, y) to pass through.',
    `EYE_MOVES = ${py(eyeMoves).replaceAll('[', '(').replaceAll(']', ',)')}`,
    '',
  ].join('\n')
}

/** moves_data.py: what the arms do for each gesture, and the reactions (face, chest and arms together). */
export function movesDataPy(): string {
  const steps = (list: readonly (readonly (number | null)[])[]) => `(${list.map((s) => `(${s.map(py).join(', ')})`).join(', ')},)`
  return [
    '# Movement, written by the Pico-Bot portal from the same lists its picture of the robot plays.',
    '# ARM_MOVES: (left arm, right arm, milliseconds) steps; an arm is a percentage of the way from',
    '# rest (0) to up (100), None leaves it where it is. TALK_BEATS: the small ones while it talks.',
    '',
    'ARM_MOVES = {',
    ...Object.entries(armMoves).map(([k, v]) => `    ${JSON.stringify(k)}: ${steps(v)},`),
    '}',
    `TALK_BEATS = (${talkBeats.map(steps).join(', ')},)`,
    `TALK_BEAT_GAP_MS = ${TALK_BEAT_GAP_MS}`,
    `TALK_BEAT_LEVEL = ${TALK_BEAT_LEVEL}`,
    '',
    '# REACTIONS: (how long it takes, ((when, face, how slowly, chest, gesture, eyes), ...)).',
    'REACTIONS = {',
    ...reactions.map((r) => `    ${JSON.stringify(r.key)}: (${r.ms}, (${(r.steps as readonly ReactionStep[]).map((s) => `(${[s.at, s.face, s.slow ?? 256, s.chest, s.gesture, s.eyes].map(py).join(', ')})`).join(', ')},)),`),
    '}',
    '',
  ].join('\n')
}

/** season_data.py: the seasonal looks, from the same list the preview draws. */
export function seasonDataPy(): string {
  return [
    '# Seasonal looks, written by the Pico-Bot portal from the same list its preview draws.',
    '# A bit is (pictures, ms per picture, pixels per dot, colour, how it moves, x, y, ms per pixel, sway, head start).',
    '',
    'SEASONS = {',
    ...seasons.map((s) => `    ${JSON.stringify(s.key)}: {'colors': ${py(s.colors ?? null)}, 'bits': (\n${s.bits.map((b) => `        ((${b.frames.map((f) => `(${f.map((row) => JSON.stringify(row)).join(', ')},)`).join(', ')},), ${[b.frameMs, b.scale, b.color, b.kind, b.x, b.y, b.msPerPx, b.sway, b.phase].map(py).join(', ')}),`).join('\n')}\n    )},`),
    '}',
    '',
  ].join('\n')
}

/** clock_data.py: the clock faces' pixel font and segment table, from the same data the preview draws. */
export function clockDataPy(): string {
  return [
    '# Clock data, written by the Pico-Bot portal from the same tables its preview draws.',
    '# FONT: 5 x 7 letters (# = lit). SEGMENTS: which of the seven segments each digit lights.',
    '',
    'FONT = {',
    ...Object.entries(FONT).map(([k, rows]) => `    ${JSON.stringify(k)}: ${py(rows)},`),
    '}',
    '',
    `SEGMENTS = ${py(SEGMENTS)}`,
    '',
    '# The weather faces: the icons\' own colours, and the words under the temperature.',
    `SKY = ${py(SKY)}`,
    `WEATHER_WORDS = ${py(weatherWords)}`,
    '',
  ].join('\n')
}

/** startup_data.py: the power-on show's timings and chimes, from the same numbers the preview plays. */
export function startupDataPy(): string {
  const t = startupTimeline
  return [
    '# The power-on show, written by the Pico-Bot portal from the same numbers its preview plays.',
    '# TIMELINE: milliseconds from power-on. CHIMES: (start ms, Hz, glide to Hz, length ms, loudness 0..1) per note.',
    '',
    `TIMELINE = ${py({ spark_end: t.sparkEnd, ring_end: t.ringEnd, split_end: t.splitEnd, hello: t.hello, end: t.end, chime_at: t.chimeAt })}`,
    `RING = ${py({ dots: startupRing.dots, radius: startupRing.radius, dot_r: startupRing.dotRadius, spark_r: startupRing.sparkRadius, eye_dot_r: startupRing.eyeDotRadius })}`,
    `ATTACK_MS = ${CHIME_ATTACK_MS}`,
    `OCTAVE = ${CHIME_OCTAVE}`,
    '',
    'CHIMES = {',
    ...chimes.map((c) => `    ${JSON.stringify(c.key)}: (${c.notes.map((n) => `(${n.at}, ${n.freq}, ${n.to ?? n.freq}, ${n.ms}, ${n.gain})`).join(', ')},),`),
    '}',
    '',
  ].join('\n')
}

/** The QR code a phone scans to join the robot's setup hotspot (an open network called Pico-Bot-Setup). */
export function setupDataPy(): string {
  const qr = qrcode(0, 'M')
  qr.addData('WIFI:T:nopass;S:Pico-Bot-Setup;;')
  qr.make()
  const size = qr.getModuleCount()
  const per = Math.ceil(size / 8)
  const bytes: number[] = []
  for (let y = 0; y < size; y++) {
    for (let b = 0; b < per; b++) {
      let v = 0
      for (let bit = 0; bit < 8; bit++) if (b * 8 + bit < size && qr.isDark(y, b * 8 + bit)) v |= 0x80 >> bit
      bytes.push(v)
    }
  }
  return ['# Made by the Pico-Bot portal: the QR code for joining the setup hotspot. Rows from the top, leftmost dot = highest bit.', `QR_SIZE = ${size}`, `QR_ROWS = bytes([${bytes.join(', ')}])`, ''].join('\n')
}

/** Which version the program files are. Kept apart from config.py, which a cable update leaves alone. */
export function versionPy(): string {
  return `# Made by the Pico-Bot portal: the version of the program files on this robot.\nVERSION = ${JSON.stringify(FIRMWARE_VERSION)}\n`
}

/** Files that are the same for every robot, made here rather than read from the firmware folder. */
const madeFiles: Record<string, () => string> = { 'chest_frames.py': chestFramesPy, 'face_data.py': faceDataPy, 'moves_data.py': movesDataPy, 'season_data.py': seasonDataPy, 'clock_data.py': clockDataPy, 'startup_data.py': startupDataPy, 'setup_data.py': setupDataPy, 'version.py': versionPy, 'roots.py': rootsPy }

/** Everything a robot can fetch for itself when it updates over Wi-Fi: all but config.py (its pins and Wi-Fi). */
export const programFiles = [...firmwareFiles, ...Object.keys(madeFiles)]

export async function programFile(name: string): Promise<string | null> {
  if (name in madeFiles) return madeFiles[name]!()
  if (!firmwareFiles.includes(name)) return null
  return assetText(await useStorage('assets:firmware').getItem(name))
}

export async function firmwareBundle(req: FirmwareRequest): Promise<{ name: string; content: string }[]> {
  const storage = useStorage('assets:firmware')
  const files: { name: string; content: string }[] = []
  for (const name of firmwareFiles) {
    const content = assetText(await storage.getItem(name))
    if (content === null) throw createError({ statusCode: 500, statusMessage: `The firmware file ${name} is missing from this server's build.` })
    files.push({ name, content })
  }
  files.push({ name: 'config.py', content: configPy(req) }, { name: 'chest_frames.py', content: chestFramesPy() }, { name: 'face_data.py', content: faceDataPy() }, { name: 'moves_data.py', content: movesDataPy() }, { name: 'season_data.py', content: seasonDataPy() }, { name: 'clock_data.py', content: clockDataPy() }, { name: 'startup_data.py', content: startupDataPy() }, { name: 'setup_data.py', content: setupDataPy() }, { name: 'roots.py', content: rootsPy() }, { name: 'version.py', content: versionPy() })
  return files
}

/** The program without config.py: for a robot that is already set up and only needs the new version, by cable. */
export async function programBundle(): Promise<{ name: string; content: string }[]> {
  const files: { name: string; content: string }[] = []
  for (const name of programFiles) {
    const content = await programFile(name)
    if (content === null) throw createError({ statusCode: 500, statusMessage: `The firmware file ${name} is missing from this server's build.` })
    files.push({ name, content })
  }
  return files
}

export function zipBundle(files: { name: string; content: string }[], folder: string): Uint8Array {
  return zipSync(Object.fromEntries(files.map((f) => [`${folder}/${f.name}`, strToU8(f.content)])), { level: 6 })
}
