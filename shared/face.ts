// The face on the round GC9A01 screen. The portal draws it as SVG (RobotFace.vue) and the firmware
// draws it with MicroPython's framebuf (firmware/face.py). Everything that decides what a face looks
// like lives here as plain data: the expressions (as "poses"), the face themes and the pixel sprites.
// The firmware generator writes the same data into face_data.py, so the preview matches the robot.
// Sizes are in the screen's own 240 x 240 pixels.

export const expressions = [
  { key: 'neutral', label: 'Neutral', emoji: '🙂', use: 'calm, default' },
  { key: 'happy', label: 'Happy', emoji: '😊', use: 'pleased, friendly, glad' },
  { key: 'sad', label: 'Sad', emoji: '😢', use: 'sorry, disappointed, bad news' },
  { key: 'angry', label: 'Angry', emoji: '😠', use: 'grumpy, annoyed, playful outrage' },
  { key: 'surprised', label: 'Surprised', emoji: '😮', use: 'wow, unexpected' },
  { key: 'sleepy', label: 'Sleepy', emoji: '😴', use: 'tired, bedtime, good night' },
  { key: 'thinking', label: 'Thinking', emoji: '🤔', use: 'pondering, not sure yet' },
  { key: 'listening', label: 'Listening', emoji: '👂', use: 'paying attention' },
  { key: 'love', label: 'Love', emoji: '😍', use: 'affection, thanks, compliments' },
  { key: 'wink', label: 'Wink', emoji: '😉', use: 'joke, secret, cheeky' },
  { key: 'excited', label: 'Excited', emoji: '🤩', use: 'great news, celebrating, can\'t wait' },
  { key: 'confused', label: 'Confused', emoji: '😕', use: 'didn\'t understand, puzzled' },
  { key: 'dizzy', label: 'Dizzy', emoji: '😵‍💫', use: 'overwhelmed, too much, spinning' },
  { key: 'shy', label: 'Shy', emoji: '☺️', use: 'flattered, bashful, blushing' },
  { key: 'bored', label: 'Bored', emoji: '😑', use: 'unimpressed, nothing to do' },
  { key: 'scared', label: 'Scared', emoji: '😨', use: 'nervous, spooky, oh no' },
] as const

export type ExpressionKey = (typeof expressions)[number]['key']
export const expressionKeys = expressions.map((e) => e.key) as unknown as [ExpressionKey, ...ExpressionKey[]]

/** Where things sit on the 240 x 240 screen. Each part is drawn in its own box, so a change only redraws that box. */
export const faceGeometry = {
  size: 240,
  eyeY: 112,
  /** From the centre of the screen to each eye's centre. */
  eyeDX: 52,
  /** The box each eye (and its cheek) is drawn in: room to glance around. */
  eyeBox: { w: 84, h: 108 },
  mouth: { x: 64, y: 168, w: 112, h: 36 },
  /** Top right, above the eyes: Zzz, a question mark, sparkles, a sweat drop. */
  extra: { x: 140, y: 20, w: 60, h: 38 },
}

// --- Poses: what each expression does with the eyes, mouth and extras ---------------------------

export type EyeShape = 'open' | 'ring' | 'happy' | 'closed' | 'heart' | 'star' | 'spiral'
export type MouthKey = 'none' | 'smile' | 'grin' | 'frown' | 'o' | 'dots' | 'listen' | 'flat' | 'wave' | 'small'
export type ExtraKey = 'none' | 'zzz' | 'question' | 'sparkle' | 'sweat'

export interface EyePose {
  shape: EyeShape
  /** Width and height as a share of the theme's normal eye. */
  w?: number
  h?: number
  /** Moves the eye down (+) or up (-), in pixels. */
  dy?: number
  /** A lid cut across the top: angry slopes down to the nose, sad down to the outside, flat is half closed. */
  lid?: 'angry' | 'sad' | 'flat'
}

export interface Pose {
  /** The eye on the viewer's left, and on the right. */
  left: EyePose
  right: EyePose
  mouth: MouthKey
  extra: ExtraKey
  cheeks: boolean
  /** Where the eyes look while this face is up, overriding the idle glancing. */
  gaze?: [number, number]
  /** Whether the eyes blink. */
  blink: boolean
  /** A little motion: excited eyes bounce, scared ones tremble. */
  motion?: 'bounce' | 'tremble'
}

const open: EyePose = { shape: 'open' }
const pose = (p: Partial<Pose> & Pick<Pose, 'left' | 'right'>): Pose => ({ mouth: 'none', extra: 'none', cheeks: false, blink: true, ...p })

export const poses: Record<ExpressionKey, Pose> = {
  neutral: pose({ left: open, right: open }),
  happy: pose({ left: { shape: 'happy' }, right: { shape: 'happy' }, blink: false }),
  sad: pose({ left: { shape: 'open', h: 0.9, lid: 'sad', dy: 4 }, right: { shape: 'open', h: 0.9, lid: 'sad', dy: 4 }, gaze: [0, 4] }),
  angry: pose({ left: { shape: 'open', lid: 'angry' }, right: { shape: 'open', lid: 'angry' } }),
  surprised: pose({ left: { shape: 'ring', w: 1.05, h: 0.95 }, right: { shape: 'ring', w: 1.05, h: 0.95 }, mouth: 'o' }),
  sleepy: pose({ left: { shape: 'closed', dy: 6 }, right: { shape: 'closed', dy: 6 }, extra: 'zzz', blink: false }),
  thinking: pose({ left: open, right: { shape: 'open', w: 0.85, h: 0.55, dy: -14 }, mouth: 'dots', gaze: [6, -4] }),
  listening: pose({ left: { shape: 'open', h: 1.05 }, right: { shape: 'open', h: 1.05 }, mouth: 'listen' }),
  love: pose({ left: { shape: 'heart' }, right: { shape: 'heart' }, cheeks: true, blink: false }),
  wink: pose({ left: open, right: { shape: 'happy' }, mouth: 'small' }),
  excited: pose({ left: { shape: 'star' }, right: { shape: 'star' }, mouth: 'grin', extra: 'sparkle', blink: false, motion: 'bounce' }),
  confused: pose({ left: { shape: 'open', h: 0.65, lid: 'flat', dy: 6 }, right: { shape: 'open', h: 1.05 }, mouth: 'wave', extra: 'question', gaze: [-4, -2] }),
  dizzy: pose({ left: { shape: 'spiral' }, right: { shape: 'spiral' }, mouth: 'wave', blink: false }),
  shy: pose({ left: { shape: 'happy', dy: 8 }, right: { shape: 'happy', dy: 8 }, mouth: 'small', cheeks: true, gaze: [-5, 6], blink: false }),
  bored: pose({ left: { shape: 'open', h: 0.9, lid: 'flat' }, right: { shape: 'open', h: 0.9, lid: 'flat' }, mouth: 'flat', gaze: [-8, 2] }),
  scared: pose({ left: { shape: 'open', w: 0.85, h: 1.08 }, right: { shape: 'open', w: 0.85, h: 1.08 }, mouth: 'wave', extra: 'sweat', motion: 'tremble' }),
}

export function poseFor(expression: string | null | undefined): Pose {
  return poses[(expression ?? 'neutral') as ExpressionKey] ?? poses.neutral
}

// --- Face themes ------------------------------------------------------------------------------

export type FaceThemeKey = 'classic' | 'soft' | 'toon' | 'anime' | 'scanner' | 'pixel'

export interface FaceTheme {
  key: FaceThemeKey
  label: string
  blurb: string
  eyeColor: string
  backgroundColor: string
  /** Cheeks, hearts and sparkles. */
  accentColor: string
  /** Soft cheeks on every face, not only the shy and loving ones. */
  blush?: boolean
  /** Mouths this theme adds to expressions that have none of their own. */
  mouths?: Partial<Record<ExpressionKey, MouthKey>>
}

export const faceThemes: FaceTheme[] = [
  { key: 'classic', label: 'Classic', blurb: 'Glowing oval eyes, as in the design.', eyeColor: '#93e3fb', backgroundColor: '#0b0f18', accentColor: '#ff6b9a' },
  { key: 'soft', label: 'Soft', blurb: 'Rounded square eyes, calm and friendly.', eyeColor: '#7cf2c1', backgroundColor: '#0b0f18', accentColor: '#ff8fab' },
  {
    key: 'toon',
    label: 'Buddy',
    blurb: 'Big friendly cartoon eyes, rosy cheeks and a smile.',
    eyeColor: '#3b2f52',
    backgroundColor: '#ffd9c4',
    accentColor: '#ff8a9a',
    blush: true,
    mouths: { neutral: 'smile', happy: 'grin', sad: 'frown', angry: 'flat', love: 'smile', listening: 'small', sleepy: 'small' },
  },
  {
    key: 'anime',
    label: 'Sparkle',
    blurb: 'Big shiny eyes with highlights and rosy cheeks.',
    eyeColor: '#9b7bff',
    backgroundColor: '#140d24',
    accentColor: '#ff7eb6',
    mouths: { neutral: 'small', happy: 'small', sad: 'frown', love: 'small' },
  },
  { key: 'scanner', label: 'Scanner', blurb: 'Sleek glowing slits, like a visor.', eyeColor: '#ff5a3c', backgroundColor: '#050505', accentColor: '#ffb03c' },
  {
    key: 'pixel',
    label: 'Pixel',
    blurb: 'Chunky 8-bit eyes, straight out of an old arcade.',
    eyeColor: '#7dff6a',
    backgroundColor: '#000000',
    accentColor: '#ff5f9e',
    mouths: { neutral: 'smile', happy: 'grin', sad: 'frown' },
  },
]

export const faceThemeKeys = faceThemes.map((t) => t.key) as [FaceThemeKey, ...FaceThemeKey[]]

export function faceTheme(key: string | null | undefined): FaceTheme {
  return faceThemes.find((t) => t.key === key) ?? faceThemes[0]!
}

/** The mouth to draw: the expression's own, or the one the theme adds. */
export function mouthFor(themeKey: string, expression: string | null | undefined): MouthKey {
  const p = poseFor(expression)
  if (p.mouth !== 'none') return p.mouth
  return faceTheme(themeKey).mouths?.[(expression ?? 'neutral') as ExpressionKey] ?? 'none'
}

/** The colours a theme used to ship with, so a face saved with them moves to the theme's new ones. */
export const retiredThemeColors: Partial<Record<FaceThemeKey, { eyeColor: string; backgroundColor: string; accentColor: string }>> = {
  // 0.2's Toon: staring white eyes with tiny pupils on sand. People found it eerie; it became Buddy.
  toon: { eyeColor: '#2b2f45', backgroundColor: '#ffd27a', accentColor: '#ff7a8a' },
}

/** Whether a theme puts cheeks on this face. */
export function cheeksFor(themeKey: string, expression: string | null | undefined): boolean {
  return poseFor(expression).cheeks || Boolean(faceTheme(themeKey).blush)
}

/** Everything that colours a face; what the previews take and what a robot gets in its config. */
export interface FaceLook {
  theme: FaceThemeKey
  eyeColor: string
  backgroundColor: string
  accentColor: string
  neuralColor: string
}

export const defaultLook: FaceLook = { theme: 'classic', eyeColor: '#93e3fb', backgroundColor: '#0b0f18', accentColor: '#ff6b9a', neuralColor: '#ab77ff' }

// --- Sizes of each theme's normal, open eye ----------------------------------------------------

/** Half width and half height of the open eye, per theme. */
export const eyeSize: Record<FaceThemeKey, { rx: number; ry: number }> = {
  classic: { rx: 29, ry: 46 },
  soft: { rx: 26, ry: 41 },
  toon: { rx: 29, ry: 33 },
  anime: { rx: 30, ry: 39 },
  scanner: { rx: 36, ry: 13 },
  pixel: { rx: 20, ry: 32 },
}

// --- Pixel theme sprites ----------------------------------------------------------------------
// '#' is a block. Eyes use 8 px blocks, mouths 6 px, drawn centred in their place.

export const PIXEL_EYE_BLOCK = 8
export const PIXEL_MOUTH_BLOCK = 6

export const pixelEyes: Record<Exclude<EyeShape, 'open' | 'ring'>, string[]> = {
  happy: ['..###..', '.#####.', '##...##', '#.....#'],
  closed: ['#.....#', '##...##', '.#####.', '..###..'],
  heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
  star: ['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '##...##'],
  spiral: ['######', '#....#', '#.##.#', '#.#..#', '#.####', '#.....'],
}

export const pixelMouths: Record<Exclude<MouthKey, 'none'>, string[]> = {
  smile: ['#......#', '.#....#.', '..####..'],
  grin: ['########', '.######.', '..####..'],
  frown: ['..####..', '.#....#.', '#......#'],
  o: ['.##.', '#..#', '#..#', '.##.'],
  dots: ['#.#.#'],
  listen: ['#........#', '.########.'],
  flat: ['######'],
  wave: ['.#...#...', '#.#.#.#.#', '...#...#.'],
  small: ['#..#', '.##.'],
}

// --- Shapes both renderers share ---------------------------------------------------------------

/** Points of the dizzy spiral, around (0, 0), turned by `turn` radians. */
export function spiralPoints(turn: number, size = 26): [number, number][] {
  const pts: [number, number][] = []
  const steps = 34
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const a = turn + t * Math.PI * 4
    const r = 2 + t * (size - 2)
    pts.push([Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)])
  }
  return pts
}

/** A five-pointed star around (0, 0). */
export function starPoints(r: number): [number, number][] {
  const pts: [number, number][] = []
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const rr = i % 2 ? r * 0.45 : r
    pts.push([Math.round(Math.cos(a) * rr), Math.round(Math.sin(a) * rr)])
  }
  return pts
}

// --- Gestures --------------------------------------------------------------------------------

export const gestures = [
  { key: 'none', label: 'None' },
  { key: 'flap', label: 'Flap arms' },
  { key: 'wave', label: 'Wave' },
  { key: 'shake', label: 'Shake head' },
  { key: 'look_left', label: 'Look left' },
  { key: 'look_right', label: 'Look right' },
  { key: 'dance', label: 'Dance' },
  { key: 'cheer', label: 'Cheer' },
  { key: 'droop', label: 'Droop arms' },
  { key: 'center', label: 'Back to rest' },
] as const

export type GestureKey = (typeof gestures)[number]['key']
export const gestureKeys = gestures.map((g) => g.key) as unknown as [GestureKey, ...GestureKey[]]
