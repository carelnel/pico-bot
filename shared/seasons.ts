// Seasonal looks: small things that float across the face for a few days a year (snow at Christmas,
// hearts around Valentine's Day, bats at Halloween) and, for some, another eye colour. The eyes
// themselves stay the chosen face theme: the season is dressing, not a different face.
//
// Each look is a handful of "bits": a tiny picture, a colour and a way of moving. Where a bit is at
// any moment is plain whole-number arithmetic on the time (bitAt below, and the same sums in
// firmware/decor.py), so the preview and the robot agree and neither has to remember anything.

export interface Bit {
  /** Pictures, '#' = a dot. More than one makes it flap or twinkle. */
  frames: string[][]
  frameMs: number
  /** How many screen pixels each dot is. */
  scale: number
  /** '#rrggbb', or 'eye' / 'accent' for the face's own colours. */
  color: string
  kind: 'fall' | 'rise' | 'drift' | 'still'
  x: number
  y: number
  /** How slowly it travels: milliseconds for each pixel. */
  msPerPx: number
  /** How far it wanders to either side as it goes. */
  sway: number
  /** Milliseconds this one is ahead of the others. */
  phase: number
}

export interface Season {
  key: string
  label: string
  emoji: string
  blurb: string
  /** First and last day, 'MM-DD'. Birthdays have none: they come from the Quirks page. */
  from?: string
  to?: string
  /** Another eye or accent colour while it is on. */
  colors?: { eye?: string; accent?: string }
  bits: Bit[]
}

const bit = (b: Partial<Bit> & Pick<Bit, 'frames' | 'color' | 'kind' | 'x' | 'y'>): Bit => ({ frameMs: 400, scale: 2, msPerPx: 60, sway: 0, phase: 0, ...b })

const FLAKE = ['.#.', '###', '.#.']
const CRYSTAL = ['#.#', '.#.', '#.#']
const DOT = ['#']
const HEART = ['.#.#.', '#####', '#####', '.###.', '..#..']
const STAR = ['..#..', '.###.', '#####', '.###.', '..#..']
const SPARK = ['.....', '..#..', '.###.', '..#..', '.....']
const BULB = ['.#.', '###', '###', '.#.']
const UNLIT = ['...', '.#.', '.#.', '...']
// A scrap of paper, turning as it falls.
const STRIP = ['##', '..']
const CHIP = ['#.', '#.']
const BALLOON = ['.###.', '#####', '#####', '.###.', '..#..', '.#...']
const BAT_UP = ['#.......#', '##.#.#.##', '#########', '.#######.', '...#.#...']
const BAT_DOWN = ['.........', '...#.#...', '#########', '###.#.###', '#.......#']

/** A row of things along the bottom rim of the round screen, below the mouth. */
function alongTheRim(count: number, make: (i: number, x: number, y: number) => Bit): Bit[] {
  return Array.from({ length: count }, (_, i) => {
    const a = ((40 + (100 * i) / (count - 1)) * Math.PI) / 180
    return make(i, Math.round(120 + 102 * Math.cos(a)) - 4, Math.round(120 + 102 * Math.sin(a)) - 6)
  })
}

const LIGHTS = ['#ff5252', '#4ddc6a', '#ffd24d', '#5aa8ff']
const CONFETTI = ['#ff5f9e', '#ffd24d', '#5aa8ff', '#7cf2c1', '#c58bff', '#ff8a3c']

export const seasons: Season[] = [
  {
    key: 'christmas',
    label: 'Christmas',
    emoji: '🎄',
    blurb: 'Snow drifting past its eyes and a string of lights along the bottom.',
    from: '12-01',
    to: '12-26',
    bits: [
      ...[18, 50, 84, 117, 150, 186, 214].map((x, i) => bit({ frames: [i % 3 === 0 ? CRYSTAL : i % 3 === 1 ? FLAKE : DOT], scale: i % 3 === 2 ? 5 : 3, color: '#e9f4ff', kind: 'fall', x, y: (i * 97) % 230, msPerPx: 52 + ((i * 23) % 40), sway: 6 + (i % 3) * 2, phase: i * 700 })),
      ...alongTheRim(8, (i, x, y) => bit({ frames: [BULB, BULB, UNLIT], frameMs: 480, scale: 3, color: LIGHTS[i % 4]!, kind: 'still', x, y, phase: i * 320 })),
    ],
  },
  {
    key: 'newyear',
    label: 'New Year',
    emoji: '🎆',
    blurb: 'Confetti coming down and stars twinkling.',
    from: '12-31',
    to: '01-01',
    bits: [
      ...[24, 58, 92, 128, 160, 196, 110, 74].map((x, i) => bit({ frames: i % 2 ? [STRIP, CHIP] : [CHIP, STRIP], frameMs: 260, scale: 4, color: CONFETTI[i % 6]!, kind: 'fall', x, y: (i * 71) % 230, msPerPx: 28 + ((i * 11) % 22), sway: 10, phase: i * 450 })),
      ...[[70, 22], [160, 18], [118, 40]].map(([x, y], i) => bit({ frames: [STAR, SPARK, SPARK], frameMs: 520, scale: 3, color: '#ffe9a3', kind: 'still', x: x!, y: y!, phase: i * 610 })),
    ],
  },
  {
    key: 'valentine',
    label: 'Valentine\'s Day',
    emoji: '💝',
    blurb: 'Little hearts floating up.',
    from: '02-12',
    to: '02-14',
    bits: [30, 76, 118, 164, 204].map((x, i) => bit({ frames: [HEART], scale: 3, color: 'accent', kind: 'rise', x, y: (i * 83) % 230, msPerPx: 70 + ((i * 17) % 36), sway: 6, phase: i * 900 })),
  },
  {
    key: 'halloween',
    label: 'Halloween',
    emoji: '🎃',
    blurb: 'Pumpkin-orange eyes, bats flitting past and a few stars.',
    from: '10-25',
    to: '10-31',
    colors: { eye: '#ff9a2e', accent: '#b06cff' },
    bits: [
      bit({ frames: [BAT_UP, BAT_DOWN], frameMs: 170, scale: 3, color: '#b06cff', kind: 'drift', x: 0, y: 30, msPerPx: 34, sway: 7 }),
      bit({ frames: [BAT_DOWN, BAT_UP], frameMs: 190, scale: 3, color: '#b06cff', kind: 'drift', x: 120, y: 206, msPerPx: 46, sway: 5, phase: 1300 }),
      ...[[60, 20], [176, 24], [22, 110], [210, 150]].map(([x, y], i) => bit({ frames: [SPARK, STAR, SPARK, SPARK], frameMs: 600, scale: 3, color: '#ffe9a3', kind: 'still', x: x!, y: y!, phase: i * 470 })),
    ],
  },
  {
    key: 'party',
    label: 'Birthday',
    emoji: '🎈',
    blurb: 'Balloons going up and confetti coming down. On your birthday and the robot\'s own days.',
    bits: [
      ...[26, 112, 198].map((x, i) => bit({ frames: [BALLOON], scale: 3, color: CONFETTI[(i * 2) % 6]!, kind: 'rise', x, y: (i * 90) % 220, msPerPx: 44 + i * 9, sway: 5, phase: i * 1100 })),
      ...[52, 84, 150, 178, 216].map((x, i) => bit({ frames: i % 2 ? [STRIP, CHIP] : [CHIP, STRIP], frameMs: 260, scale: 4, color: CONFETTI[(i + 1) % 6]!, kind: 'fall', x, y: (i * 61) % 230, msPerPx: 30 + ((i * 13) % 20), sway: 9, phase: i * 500 })),
    ],
  },
]

export const seasonKeys = seasons.map((s) => s.key) as [string, ...string[]]
/** What the setting can be: by the calendar, never, or one look all the time (to try it, or because you like it). */
export const seasonalChoices = ['auto', 'off', ...seasonKeys] as [string, ...string[]]

export function season(key: string | null | undefined): Season | undefined {
  return seasons.find((s) => s.key === key)
}

/** The look for this day of the year by the calendar, if any. `special` is today's own occasion (a birthday) from the Quirks page. */
export function seasonOn(month: number, day: number, special?: string | null): string | null {
  if (special === 'birthday_owner' || special === 'birthday_robot') return 'party'
  const md = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  for (const s of seasons) {
    if (!s.from || !s.to) continue
    if (s.from <= s.to ? md >= s.from && md <= s.to : md >= s.from || md <= s.to) return s.key
  }
  return null
}

/** The look a face wears: the setting, or today's when the setting follows the calendar. */
export function seasonFor(setting: string | null | undefined, month: number, day: number, special?: string | null): string | null {
  if (!setting || setting === 'off') return null
  if (setting === 'auto') return seasonOn(month, day, special)
  return season(setting) ? setting : null
}

/** The same for a robot's own settings: following the calendar is one of the ways the day changes its look, so it needs `followsDay`. */
export function seasonWorn(face: { seasonal: string; followsDay: boolean }, month: number, day: number, special?: string | null): string | null {
  return face.seasonal === 'auto' && !face.followsDay ? null : seasonFor(face.seasonal, month, day, special)
}

export const bitSize = (b: Bit): [number, number] => [b.frames[0]![0]!.length * b.scale, b.frames[0]!.length * b.scale]

/** Where a bit is `t` milliseconds in, and which of its pictures shows: written into `out` as [x, y, picture]. */
export function bitAt(b: Bit, t: number, out: number[]): number[] {
  const [w, h] = bitSize(b)
  const p = ((t + b.phase) >> 2) & 1023
  let s = (b.sway * (p < 512 ? p - 256 : 768 - p)) >> 8
  s -= s & 1
  let x = b.x
  let y = b.y
  if (b.kind === 'fall' || b.kind === 'rise') {
    y = (b.y + Math.floor(t / b.msPerPx)) % (241 - h)
    y -= y & 1
    if (b.kind === 'rise') y = 240 - h - y
    x += s
  } else if (b.kind === 'drift') {
    x = (b.x + Math.floor(t / b.msPerPx)) % (241 - w)
    x -= x & 1
    y += s
  }
  out[0] = x < 0 ? 0 : x > 240 - w ? 240 - w : x
  out[1] = y < 0 ? 0 : y > 240 - h ? 240 - h : y
  out[2] = Math.floor((t + b.phase) / b.frameMs) % b.frames.length
  return out
}
