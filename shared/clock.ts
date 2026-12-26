// Clock faces for the round 240 x 240 screen, shown when the robot has been left alone for a while.
// clockShapes() turns a face and a time into a short list of plain shapes (ellipses, boxes, polygons
// and thick lines). The portal draws that list as SVG (ClockFace.vue); the firmware's clock.py builds
// the very same list, with the same arithmetic, and draws it with framebuf. Tests compare the two.
// The font and the face list travel to the robot in clock_data.py, written from this file.
import { mixHex } from './color'
import type { RobotWeather } from './weather'
import { weatherWords } from './weather'

export type ClockFaceKey = 'classic' | 'skeleton' | 'chrono' | 'minimal' | 'orbit' | 'digital' | 'flip' | 'arcade' | 'peekaboo' | 'weather' | 'skyclock' | 'own'

export interface ClockPalette {
  /** Screen, hands and digits, second hand and highlights. */
  bg: string
  fg: string
  accent: string
}

export interface ClockFace {
  key: ClockFaceKey
  label: string
  /** 'weather' faces show the current weather (shared/weather.ts) with the time. */
  kind: 'analog' | 'digital' | 'weather'
  blurb: string
  colors: ClockPalette
}

export const clockFaces: ClockFace[] = [
  { key: 'classic', label: 'Classic', kind: 'analog', blurb: 'A proper watch dial with a red seconds hand.', colors: { bg: '#0b0f18', fg: '#eef2f8', accent: '#ff5a5f' } },
  { key: 'skeleton', label: 'Skeleton', kind: 'analog', blurb: 'An open mechanical watch: brass gears tick round behind the hands.', colors: { bg: '#120d08', fg: '#f1dfb8', accent: '#d08a3c' } },
  { key: 'chrono', label: 'Chronograph', kind: 'analog', blurb: 'A pilot\'s watch with three little dials: seconds, 24 hours and the date.', colors: { bg: '#141a22', fg: '#f2efe6', accent: '#ffb547' } },
  { key: 'minimal', label: 'Minimal', kind: 'analog', blurb: 'Twelve dots, two soft hands, on warm paper.', colors: { bg: '#f4efe6', fg: '#2d2a32', accent: '#ff7a45' } },
  { key: 'orbit', label: 'Orbit', kind: 'analog', blurb: 'Little planets for hours and minutes, a ring of seconds.', colors: { bg: '#0d0b1f', fg: '#93e3fb', accent: '#ffb3d1' } },
  { key: 'digital', label: 'Digital', kind: 'digital', blurb: 'Big glowing segment digits with the date.', colors: { bg: '#05070c', fg: '#7cf2c1', accent: '#ffd166' } },
  { key: 'flip', label: 'Flip', kind: 'digital', blurb: 'A retro flip clock: two tiles, split down the middle.', colors: { bg: '#0f0f12', fg: '#f5f3ee', accent: '#ff6b4a' } },
  { key: 'arcade', label: 'Arcade', kind: 'digital', blurb: 'Chunky 8-bit digits and a seconds bar.', colors: { bg: '#000000', fg: '#7dff6a', accent: '#ff5f9e' } },
  { key: 'peekaboo', label: 'Peekaboo', kind: 'digital', blurb: 'Sleepy eyes peeking over the time. Still him, just resting.', colors: { bg: '#0b0f18', fg: '#93e3fb', accent: '#ff6b9a' } },
  { key: 'weather', label: 'Weather', kind: 'weather', blurb: 'The sky outside right now, big and animated, with the temperature, today\'s high and low, and the time.', colors: { bg: '#0c1630', fg: '#f4f7ff', accent: '#ffc531' } },
  { key: 'skyclock', label: 'Time & weather', kind: 'weather', blurb: 'The time up top, and underneath a little sky with the temperature.', colors: { bg: '#0a1220', fg: '#e8f1ff', accent: '#7cc4ff' } },
  { key: 'own', label: 'Your own', kind: 'analog', blurb: 'Put together by you: the dial, the hands, the numbers and what goes in the middle.', colors: { bg: '#0b0f18', fg: '#eef2f8', accent: '#ffb547' } },
]

export const clockFaceKeys = clockFaces.map((c) => c.key) as [ClockFaceKey, ...ClockFaceKey[]]

export function clockFace(key: string | null | undefined): ClockFace {
  return clockFaces.find((c) => c.key === key) ?? clockFaces[0]!
}

// --- A clock face of your own --------------------------------------------------------------------

export const clockDials = [
  { key: 'ticks', label: 'Watch ticks' },
  { key: 'bars', label: 'Twelve bars' },
  { key: 'dots', label: 'Twelve dots' },
  { key: 'minutes', label: 'Sixty dots' },
  { key: 'ring', label: 'A ring' },
  { key: 'none', label: 'Nothing' },
] as const
export const clockHands = [
  { key: 'sword', label: 'Tapered' },
  { key: 'bars', label: 'Soft bars' },
  { key: 'slim', label: 'Slim' },
  { key: 'breguet', label: 'With a ring' },
  { key: 'planets', label: 'Planets' },
  { key: 'digits', label: 'Digits instead' },
] as const
export const clockNumbers = [
  { key: 'none', label: 'None' },
  { key: 'four', label: '12, 3, 6, 9' },
  { key: 'twelve', label: 'All twelve' },
  { key: 'roman', label: 'Roman' },
] as const
export const clockSeconds = [
  { key: 'hand', label: 'A thin hand' },
  { key: 'dot', label: 'A dot going round' },
  { key: 'ring', label: 'A ring filling up' },
] as const
export const clockSlots = [
  { key: 'none', label: 'Nothing' },
  { key: 'date', label: 'The date' },
  { key: 'time', label: 'The time in digits' },
  { key: 'weather', label: 'The weather' },
  { key: 'words', label: 'Words of yours' },
] as const
type KeyOf<T extends readonly { key: string }[]> = T[number]['key']
export const keysOf = <T extends readonly { key: string }[]>(list: T) => list.map((x) => x.key) as [KeyOf<T>, ...KeyOf<T>[]]

/** What a clock face of your own is made of. */
export interface ClockDesign {
  dial: KeyOf<typeof clockDials>
  hands: KeyOf<typeof clockHands>
  numbers: KeyOf<typeof clockNumbers>
  seconds: KeyOf<typeof clockSeconds>
  /** What sits above the middle, and below it. */
  above: KeyOf<typeof clockSlots>
  below: KeyOf<typeof clockSlots>
  /** For 'words': capitals, figures and spaces, ten at most. */
  words: string
  colors: ClockPalette
}
export const defaultDesign: ClockDesign = { dial: 'bars', hands: 'sword', numbers: 'none', seconds: 'hand', above: 'none', below: 'date', words: '', colors: { bg: '#0b0f18', fg: '#eef2f8', accent: '#ffb547' } }

export const CLOCK_WORDS_MAX = 10
/** Words as the dial's font can show them. */
export const clockWords = (s: string): string => s.normalize('NFD').toUpperCase().replace(/[^A-Z0-9 :-]/g, '').replace(/ +/g, ' ').trimStart().slice(0, CLOCK_WORDS_MAX)

/** A time in figures, for on the screen: "17:05", or "5:05 PM". */
export function clockFigures(d: Date, hour24: boolean): string {
  const [h, m] = [d.getHours(), String(d.getMinutes()).padStart(2, '0')]
  return hour24 ? `${h}:${m}` : `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`
}

/** Whether a face shows the weather, so new weather means drawing it again. */
export const showsWeather = (key: string, design?: ClockDesign | null): boolean => clockFace(key).kind === 'weather' || (key === 'own' && (design?.above === 'weather' || design?.below === 'weather'))

/** How much of the main colour the faint parts (unlit segments, the dial's small ticks) get. */
export const DIM = 0.2

// --- Time ---------------------------------------------------------------------------------------

/** A wall-clock time. wd: 0 is Monday. */
export interface ClockTime {
  y: number
  mo: number
  d: number
  h: number
  m: number
  s: number
  wd: number
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** A valid IANA time zone, or undefined for this machine's own. */
export function validTimeZone(tz: string | null | undefined): string | undefined {
  if (!tz) return undefined
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz })
    return tz
  } catch {
    return undefined
  }
}

/** The wall-clock time in a time zone ('' is this machine's own). */
export function clockTime(tz?: string | null, at = new Date()): ClockTime {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: validTimeZone(tz),
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    weekday: 'short',
  }).formatToParts(at)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return { y: +get('year'), mo: +get('month'), d: +get('day'), h: +get('hour') % 24, m: +get('minute'), s: +get('second'), wd: Math.max(0, WEEKDAYS.indexOf(get('weekday'))) }
}

/** A Date whose local fields (getHours and so on) read the wall-clock time in that zone. */
export function zonedDate(tz?: string | null, at = new Date()): Date {
  const t = clockTime(tz, at)
  return new Date(t.y, t.mo - 1, t.d, t.h, t.m, t.s)
}

// --- The pixel font -----------------------------------------------------------------------------
// 5 x 7 blocks per letter, '#' lit. Used for dates, numerals on dials and the Arcade digits.

export const FONT: Record<string, string[]> = {
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  ':': ['.....', '..#..', '..#..', '.....', '..#..', '..#..', '.....'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '..#..', '.#...'],
  '\'': ['..#..', '..#..', '.....', '.....', '.....', '.....', '.....'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
  ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '%': ['##..#', '##.#.', '...#.', '..#..', '.#...', '.#.##', '#..##'],
  '°': ['.##..', '#..#.', '#..#.', '.##..', '.....', '.....', '.....'],
}

// --- Segment digits -----------------------------------------------------------------------------

/** Which of the seven segments (a top, b top right, c bottom right, d bottom, e bottom left, f top left, g middle) each digit lights. */
export const SEGMENTS: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
}

// --- Shapes ------------------------------------------------------------------------------------

/** e: ellipse (cx, cy, rx, ry); r: box (x, y, w, h); p: polygon; l: thick line with round ends (points, width). */
export type ClockShape =
  | ['e', number, number, number, number, string]
  | ['r', number, number, number, number, string]
  | ['p', [number, number][], string]
  | ['l', [number, number][], number, string]

export interface ClockOptions {
  hour24: boolean
  showSeconds: boolean
  showDate: boolean
  /** The clock face of your own, for the face 'own'. */
  own?: ClockDesign | null
}

/** Rounds half up, the same in JavaScript and in MicroPython (whose round() rounds half to even). */
const r = (x: number) => Math.floor(x + 0.5)

export function polar(cx: number, cy: number, radius: number, turn: number): [number, number] {
  // turn: 0 is twelve o'clock, 1 is all the way round, clockwise.
  const a = turn * 2 * Math.PI
  return [r(cx + Math.sin(a) * radius), r(cy - Math.cos(a) * radius)]
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** Width of a line of the pixel font, at a block size. */
export function textWidth(text: string, scale: number): number {
  return text.length * 6 * scale - scale
}

/** A line of the pixel font, centred on cx, its top at y. gap: blank pixels between blocks. */
export function text(out: ClockShape[], str: string, cx: number, y: number, scale: number, color: string, gap = 0) {
  let x = cx - Math.floor(textWidth(str, scale) / 2)
  for (const ch of str) {
    const rows = FONT[ch] ?? FONT[' ']!
    for (let row = 0; row < 7; row++) {
      // Runs of lit blocks become one box (fewer shapes), unless the blocks show gaps.
      let col = 0
      while (col < 5) {
        if (rows[row]![col] !== '#') {
          col++
          continue
        }
        let end = col
        if (gap) end = col + 1
        else while (end < 5 && rows[row]![end] === '#') end++
        out.push(['r', x + col * scale, y + row * scale, (end - col) * scale - gap, scale - gap, color])
        col = end
      }
    }
    x += 6 * scale
  }
}

/** One segment from (x0, y0) to (x1, y1), as a pointed bar (style 'hex') or a rounded one ('round'). */
function segment(out: ClockShape[], x0: number, y0: number, x1: number, y1: number, t: number, style: 'hex' | 'round', color: string) {
  const h = Math.floor(t / 2)
  const g = 1
  if (style === 'round') {
    const k = h + g
    if (y0 === y1) out.push(['l', [[x0 + k, y0], [x1 - k, y1]], t, color])
    else out.push(['l', [[x0, y0 + k], [x1, y1 - k]], t, color])
    return
  }
  if (y0 === y1) {
    const a = x0 + g
    const b = x1 - g
    out.push(['p', [[a, y0], [a + h, y0 - h], [b - h, y0 - h], [b, y0], [b - h, y0 + h], [a + h, y0 + h]], color])
  } else {
    const a = y0 + g
    const b = y1 - g
    out.push(['p', [[x0, a], [x0 + h, a + h], [x0 + h, b - h], [x0, b], [x0 - h, b - h], [x0 - h, a + h]], color])
  }
}

/** A seven-segment digit in the box (x, y, w, h). Unlit segments are drawn in `off` when given. */
export function digit(out: ClockShape[], ch: string, x: number, y: number, w: number, hh: number, t: number, style: 'hex' | 'round', on: string, off: string | null) {
  const lit = SEGMENTS[ch] ?? ''
  const h = Math.floor(t / 2)
  const xl = x + h
  const xr = x + w - h
  const yt = y + h
  const ym = y + Math.floor(hh / 2)
  const yb = y + hh - h
  const segs: [string, number, number, number, number][] = [
    ['a', xl, yt, xr, yt],
    ['b', xr, yt, xr, ym],
    ['c', xr, ym, xr, yb],
    ['d', xl, yb, xr, yb],
    ['e', xl, ym, xl, yb],
    ['f', xl, yt, xl, ym],
    ['g', xl, ym, xr, ym],
  ]
  for (const [name, x0, y0, x1, y1] of segs) {
    const isOn = lit.includes(name)
    if (isOn || off) segment(out, x0, y0, x1, y1, t, style, isOn ? on : off!)
  }
}

/** Hours to show: 0-23, or 1-12 with a flag for the afternoon. */
function hours(t: ClockTime, hour24: boolean): [number, boolean] {
  if (hour24) return [t.h, false]
  const h12 = t.h % 12 === 0 ? 12 : t.h % 12
  return [h12, t.h >= 12]
}

function dateLine(t: ClockTime): string {
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  return `${WEEKDAYS[t.wd]!.toUpperCase()} ${t.d} ${months[t.mo - 1] ?? ''}`
}

/** A tapered hand: wide at the centre, narrow at the tip. */
function hand(out: ClockShape[], turn: number, length: number, tail: number, base: number, tip: number, color: string) {
  const a = turn * 2 * Math.PI
  const dx = Math.sin(a)
  const dy = -Math.cos(a)
  const px = -dy
  const py = dx
  const bx = 120 - dx * tail
  const by = 120 - dy * tail
  const tx = 120 + dx * length
  const ty = 120 + dy * length
  out.push([
    'p',
    [
      [r(bx + px * base), r(by + py * base)],
      [r(tx + px * tip), r(ty + py * tip)],
      [r(tx - px * tip), r(ty - py * tip)],
      [r(bx - px * base), r(by - py * base)],
    ],
    color,
  ])
}

/** A box with rounded corners. */
export function rbox(out: ClockShape[], x: number, y: number, w: number, h: number, rad: number, color: string) {
  out.push(['r', x + rad, y, w - 2 * rad, h, color], ['r', x, y + rad, w, h - 2 * rad, color])
  for (const [cx, cy] of [[x + rad, y + rad], [x + w - rad - 1, y + rad], [x + rad, y + h - rad - 1], [x + w - rad - 1, y + h - rad - 1]] as const) out.push(['e', cx, cy, rad, rad, color])
}

/** A gear: teeth all round, a dark inner disc with four spokes, and a hub. turn: how far it has turned. */
function gear(out: ClockShape[], cx: number, cy: number, radius: number, teeth: number, turn: number, body: string, inner: string, bg: string) {
  const pts: [number, number][] = []
  const step = 1 / teeth
  for (let k = 0; k < teeth; k++) {
    const base = turn + k * step
    pts.push(polar(cx, cy, radius - 6, base - step * 0.32), polar(cx, cy, radius, base - step * 0.17), polar(cx, cy, radius, base + step * 0.17), polar(cx, cy, radius - 6, base + step * 0.32))
  }
  out.push(['p', pts, body], ['e', cx, cy, radius - 12, radius - 12, inner])
  for (let k = 0; k < 4; k++) out.push(['l', [[cx, cy], polar(cx, cy, radius - 13, turn + k / 4)], 5, body])
  out.push(['e', cx, cy, 7, 7, body], ['e', cx, cy, 3, 3, bg])
}

/** A Breguet hand: a slim shaft with an open ring near the tip. */
function breguet(out: ClockShape[], turn: number, length: number, width: number, color: string, bg: string) {
  out.push(['l', [[120, 120], polar(120, 120, r(length * 0.62), turn)], width, color])
  const [x, y] = polar(120, 120, r(length * 0.7), turn)
  out.push(['e', x, y, 6, 6, color], ['e', x, y, 3, 3, bg])
  out.push(['l', [polar(120, 120, r(length * 0.78), turn), polar(120, 120, length, turn)], Math.max(2, width - 1), color])
}

// --- The sky (weather faces) ----------------------------------------------------------------------

/** The weather icons' own colours: a sun stays yellow whatever the face's colours are. */
export const SKY = { sun: '#ffc531', moon: '#f2e7b5', cloud: '#dfe6f0', shade: '#9aa7ba', rain: '#4f9cff', snow: '#ffffff', bolt: '#ffd84a' }

/** A puffy cloud about s wide, centred on (cx, cy). */
function cloud(out: ClockShape[], cx: number, cy: number, s: number, color: string) {
  out.push(['e', r(cx - 0.5 * s), r(cy + 0.15 * s), r(0.3 * s), r(0.3 * s), color])
  out.push(['e', r(cx + 0.5 * s), r(cy + 0.15 * s), r(0.3 * s), r(0.3 * s), color])
  out.push(['e', r(cx - 0.1 * s), r(cy - 0.12 * s), r(0.42 * s), r(0.42 * s), color])
  out.push(['e', r(cx + 0.32 * s), r(cy - 0.02 * s), r(0.32 * s), r(0.32 * s), color])
  out.push(['r', r(cx - 0.5 * s), r(cy + 0.05 * s), r(s), r(0.4 * s) + 1, color])
}

export function sun(out: ClockShape[], cx: number, cy: number, s: number, step: number) {
  const twist = (step % 2) / 16
  const w = Math.max(2, r(0.1 * s))
  for (let k = 0; k < 8; k++) out.push(['l', [polar(cx, cy, 0.56 * s, k / 8 + twist), polar(cx, cy, 0.76 * s, k / 8 + twist)], w, SKY.sun])
  out.push(['e', r(cx), r(cy), r(0.4 * s), r(0.4 * s), SKY.sun])
}

/** Short slanted drops (rain) or dots (snow) under a cloud, falling a step each second. */
function falling(out: ClockShape[], cx: number, cy: number, s: number, step: number, kind: 'rain' | 'snow', count: number) {
  for (let i = 0; i < count; i++) {
    const x = r(cx + (-0.45 + (0.9 / (count - 1)) * i) * s)
    const phase = (step + i) % 3
    const y = r(cy + (0.32 + 0.12 * phase) * s)
    if (kind === 'rain') out.push(['l', [[x, y], [x - r(0.08 * s), y + r(0.2 * s)]], Math.max(2, r(0.07 * s)), SKY.rain])
    else out.push(['e', x, y + r(0.06 * s), Math.max(2, r(0.06 * s)), Math.max(2, r(0.06 * s)), SKY.snow])
  }
}

/** A weather icon about s across, centred on (cx, cy). step: seconds, for the little animations. */
export function sky(out: ClockShape[], icon: string, cx: number, cy: number, s: number, step: number, bg: string) {
  if (icon === 'sun') sun(out, cx, cy, s, step)
  else if (icon === 'night') {
    out.push(['e', r(cx), r(cy), r(0.5 * s), r(0.5 * s), SKY.moon])
    out.push(['e', r(cx + 0.26 * s), r(cy - 0.18 * s), r(0.42 * s), r(0.42 * s), bg])
    const stars: [number, number][] = [[0.55, -0.55], [0.7, 0.25], [-0.65, 0.6]]
    stars.forEach(([dx, dy], i) => {
      const big = (step + i) % 3 === 0
      const rr = big ? Math.max(2, r(0.06 * s)) : 1
      out.push(['e', r(cx + dx * s), r(cy + dy * s), rr, rr, SKY.moon])
    })
  } else if (icon === 'partly') {
    sun(out, cx - 0.28 * s, cy - 0.25 * s, 0.7 * s, step)
    cloud(out, cx + 0.1 * s, cy + 0.12 * s, 0.85 * s, SKY.cloud)
  } else if (icon === 'fog') {
    cloud(out, cx, cy - 0.22 * s, 0.85 * s, SKY.shade)
    for (let i = 0; i < 3; i++) {
      const y = r(cy + (0.3 + 0.2 * i) * s)
      const off = ((step + i) % 2) * r(0.12 * s)
      out.push(['l', [[r(cx - 0.6 * s) + off, y], [r(cx + 0.48 * s) + off, y]], Math.max(3, r(0.09 * s)), SKY.cloud])
    }
  } else if (icon === 'rain') {
    cloud(out, cx, cy - 0.22 * s, 0.9 * s, SKY.cloud)
    falling(out, cx, cy, s, step, 'rain', 4)
  } else if (icon === 'storm') {
    cloud(out, cx, cy - 0.22 * s, 0.9 * s, SKY.shade)
    falling(out, cx, cy, s, step, 'rain', 2)
    if (step % 4 !== 3) {
      const bolt: [number, number][] = [[0.08, 0.1], [-0.16, 0.5], [0.02, 0.5], [-0.08, 0.84], [0.24, 0.38], [0.06, 0.38], [0.18, 0.1]]
      out.push(['p', bolt.map(([dx, dy]) => [r(cx + dx * s), r(cy + dy * s)] as [number, number]), SKY.bolt])
    }
  } else if (icon === 'snow') {
    cloud(out, cx, cy - 0.22 * s, 0.9 * s, SKY.cloud)
    falling(out, cx, cy, s, step, 'snow', 4)
  } else {
    // Cloudy: a grey cloud behind a white one.
    cloud(out, cx + 0.22 * s, cy - 0.14 * s, 0.7 * s, SKY.shade)
    cloud(out, cx - 0.08 * s, cy + 0.06 * s, 0.9 * s, SKY.cloud)
  }
}

/** A temperature in big round segment digits with a degree ring, centred on cx. */
function bigTemp(out: ClockShape[], temp: number, cx: number, top: number, w: number, h: number, th: number, color: string, bg: string) {
  const digits = String(Math.abs(temp))
  const gap = Math.floor((w * 3) / 10)
  const signW = temp < 0 ? Math.floor((w * 6) / 10) + gap : 0
  const deg = Math.floor((h * 13) / 100)
  const total = signW + digits.length * w + (digits.length - 1) * gap + gap + deg * 2
  let x = cx - Math.floor(total / 2)
  const half = Math.floor(th / 2)
  if (temp < 0) {
    out.push(['l', [[x + half, top + Math.floor(h / 2)], [x + signW - gap - half, top + Math.floor(h / 2)]], th, color])
    x += signW
  }
  for (const ch of digits) {
    digit(out, ch, x, top, w, h, th, 'round', color, null)
    x += w + gap
  }
  out.push(['e', x + deg, top + deg, deg, deg, color], ['e', x + deg, top + deg, Math.max(1, deg - half - 1), Math.max(1, deg - half - 1), bg])
}

function hiLo(w: RobotWeather): string {
  return w.hi === null || w.lo === null ? '' : `H${w.hi} L${w.lo}`
}

/** One thing in the middle of a clock face of your own, centred on (120, cy). */
function slot(out: ClockShape[], what: ClockDesign['above'], cy: number, t: ClockTime, opts: ClockOptions, d: ClockDesign, colors: ClockPalette, weather: RobotWeather | null) {
  const { bg, fg, accent } = colors
  const soft = mixHex(bg, fg, 0.6)
  if (what === 'date') text(out, `${WEEKDAYS[t.wd]!.toUpperCase()} ${t.d}`, 120, cy - 7, 2, accent)
  else if (what === 'time') {
    const [hh] = hours(t, opts.hour24)
    text(out, `${opts.hour24 ? pad2(hh) : hh}:${pad2(t.m)}`, 120, cy - 7, 2, soft)
  } else if (what === 'words') text(out, d.words, 120, cy - 7, 2, soft)
  else if (what === 'weather') {
    if (weather) {
      sky(out, weather.icon, 98, cy, 26, opts.showSeconds ? t.s : 0, bg)
      text(out, `${weather.temp}°`, 142, cy - 7, 2, fg)
    } else text(out, '--', 120, cy - 7, 2, soft)
  }
}

/** A clock face of your own. The same list, in the same order, as _own() in firmware/clock.py. */
function ownShapes(out: ClockShape[], t: ClockTime, opts: ClockOptions, d: ClockDesign, colors: ClockPalette, weather: RobotWeather | null, hourTurn: number, minuteTurn: number) {
  const { bg, fg, accent } = colors
  const dim = mixHex(bg, fg, DIM)
  const half = mixHex(bg, fg, 0.55)
  const major = mixHex(bg, fg, 0.7)
  const secs = opts.showSeconds
  if (d.dial === 'ticks' || d.dial === 'minutes') {
    for (let i = 0; i < 60; i++) {
      const five = i % 5 === 0
      if (five && d.dial === 'ticks') out.push(['l', [polar(120, 120, 100, i / 60), polar(120, 120, 110, i / 60)], i % 15 === 0 ? 6 : 4, i % 15 === 0 ? fg : major])
      else {
        const [x, y] = polar(120, 120, 107, i / 60)
        out.push(['e', x, y, five ? 3 : 1, five ? 3 : 1, five ? fg : half])
      }
    }
  } else if (d.dial === 'bars') {
    for (let i = 0; i < 12; i++) out.push(['l', [polar(120, 120, i % 3 === 0 ? 96 : 101, i / 12), polar(120, 120, 109, i / 12)], i % 3 === 0 ? 7 : 5, i % 3 === 0 ? fg : major])
  } else if (d.dial === 'dots') {
    for (let i = 0; i < 12; i++) {
      const [x, y] = polar(120, 120, 104, i / 12)
      const rad = i % 3 === 0 ? 5 : 3
      out.push(['e', x, y, rad, rad, i === 0 ? accent : i % 3 === 0 ? fg : half])
    }
  } else if (d.dial === 'ring') out.push(['e', 120, 120, 110, 110, major], ['e', 120, 120, 107, 107, bg])
  // The numbers move out to the edge when there is no dial to stay inside of.
  const wide = d.dial === 'none' ? 14 : 0
  if (d.numbers === 'twelve') {
    for (let i = 1; i <= 12; i++) {
      const [x, y] = polar(120, 120, 84 + wide, i / 12)
      text(out, String(i), x, y - 7, 2, i % 3 === 0 ? fg : major)
    }
  } else if (d.numbers !== 'none') {
    const names = d.numbers === 'roman' ? ['XII', 'III', 'VI', 'IX'] : ['12', '3', '6', '9']
    const scale = d.numbers === 'roman' ? 2 : 3
    for (let i = 0; i < 4; i++) {
      const [x, y] = polar(120, 120, 80 + wide, i / 4)
      text(out, names[i]!, x, y - Math.floor((7 * scale) / 2), scale, major)
    }
  }
  slot(out, d.above, 82, t, opts, d, colors, weather)
  slot(out, d.below, 158, t, opts, d, colors, weather)
  if (d.hands === 'digits') {
    const [hh, pm] = hours(t, opts.hour24)
    const scale = d.numbers === 'none' ? 6 : 4
    text(out, `${opts.hour24 ? pad2(hh) : hh}:${pad2(t.m)}`, 120, 120 - Math.floor((7 * scale) / 2), scale, fg)
    if (!opts.hour24 && d.below === 'none') text(out, pm ? 'PM' : 'AM', 120, 151, 2, half)
  } else if (d.hands === 'sword') {
    hand(out, hourTurn, 56, 12, 6, 3, fg)
    hand(out, minuteTurn, 88, 14, 5, 2, fg)
  } else if (d.hands === 'bars') {
    out.push(['l', [[120, 120], polar(120, 120, 52, hourTurn)], 12, fg])
    out.push(['l', [[120, 120], polar(120, 120, 82, minuteTurn)], 8, fg])
  } else if (d.hands === 'slim') {
    out.push(['l', [polar(120, 120, -14, hourTurn), polar(120, 120, 58, hourTurn)], 5, fg])
    out.push(['l', [polar(120, 120, -14, minuteTurn), polar(120, 120, 90, minuteTurn)], 3, fg])
  } else if (d.hands === 'breguet') {
    breguet(out, hourTurn, 56, 5, fg, bg)
    breguet(out, minuteTurn, 88, 4, fg, bg)
  } else {
    const [hx, hy] = polar(120, 120, 46, hourTurn)
    out.push(['e', hx, hy, 14, 14, bg], ['e', hx, hy, 12, 12, fg])
    const [mx, my] = polar(120, 120, 82, minuteTurn)
    out.push(['e', mx, my, 10, 10, bg], ['e', mx, my, 8, 8, accent])
  }
  const cap = d.hands !== 'digits' && d.hands !== 'planets'
  if (secs) {
    if (d.seconds === 'hand') {
      // Without other hands in the middle to turn with, only its far end is drawn, so it doesn't cross the digits.
      out.push(['l', [polar(120, 120, cap ? -20 : 88, t.s / 60), polar(120, 120, 98, t.s / 60)], 2, accent])
    } else if (d.seconds === 'dot') {
      const [x, y] = polar(120, 120, 107, t.s / 60)
      out.push(['e', x, y, 7, 7, bg], ['e', x, y, 5, 5, accent])
    } else
      for (let i = 0; i < 60; i++) {
        const [x, y] = polar(120, 120, 116, i / 60)
        out.push(['e', x, y, 2, 2, i <= t.s ? accent : dim])
      }
  }
  if (cap) out.push(['e', 120, 120, d.hands === 'bars' ? 9 : 6, d.hands === 'bars' ? 9 : 6, secs && d.seconds === 'hand' ? accent : fg], ['e', 120, 120, 2, 2, bg])
}

/** The shapes of a clock face at a time, background first. */
export function clockShapes(key: string, t: ClockTime, opts: ClockOptions, colors: ClockPalette, weather: RobotWeather | null = null): ClockShape[] {
  const { bg, fg, accent } = colors
  const dim = mixHex(bg, fg, DIM)
  const out: ClockShape[] = [['r', 0, 0, 240, 240, bg]]
  const secs = opts.showSeconds
  const hourTurn = ((t.h % 12) + t.m / 60) / 12
  const minuteTurn = (t.m + (secs ? t.s / 60 : 0)) / 60
  const [hh, pm] = hours(t, opts.hour24)
  const face = clockFace(key).key

  if (face === 'own') ownShapes(out, t, opts, opts.own ?? defaultDesign, colors, weather, hourTurn, minuteTurn)
  else if (face === 'classic') {
    for (let i = 0; i < 60; i++) {
      if (i % 5 === 0) out.push(['l', [polar(120, 120, 101, i / 60), polar(120, 120, 112, i / 60)], i % 15 === 0 ? 6 : 4, i % 15 === 0 ? fg : mixHex(bg, fg, 0.7)])
      else {
        const [x, y] = polar(120, 120, 109, i / 60)
        out.push(['e', x, y, 1, 1, dim])
      }
    }
    for (const [n, turn] of [[12, 0], [3, 0.25], [6, 0.5], [9, 0.75]] as const) {
      const [x, y] = polar(120, 120, 80, turn)
      text(out, String(n), x, y - 10, 3, mixHex(bg, fg, 0.55))
    }
    if (opts.showDate) {
      const s = `${WEEKDAYS[t.wd]!.toUpperCase()} ${t.d}`
      const w = textWidth(s, 2)
      out.push(['r', 120 - Math.floor(w / 2) - 5, 147, w + 10, 22, mixHex(bg, fg, 0.12)])
      text(out, s, 120, 151, 2, accent)
    }
    hand(out, hourTurn, 56, 12, 6, 3, fg)
    hand(out, minuteTurn, 88, 14, 5, 2, fg)
    if (secs) {
      out.push(['l', [polar(120, 120, -22, t.s / 60), polar(120, 120, 96, t.s / 60)], 2, accent])
      out.push(['e', ...polar(120, 120, 96, t.s / 60), 3, 3, accent])
    }
    out.push(['e', 120, 120, 6, 6, secs ? accent : fg], ['e', 120, 120, 2, 2, bg])
  } else if (face === 'skeleton') {
    // The movement: four meshing gears that step round once a second (once a minute without seconds).
    const brass = mixHex(bg, accent, 0.8)
    const dark = mixHex(bg, accent, 0.3)
    const t1 = (secs ? t.s : t.m) / 36
    gear(out, 92, 92, 44, 18, t1, brass, dark, bg)
    gear(out, 142, 142, 30, 12, -t1 * 1.5 + 0.5 / 12, mixHex(bg, fg, 0.7), dark, bg)
    gear(out, 150, 77, 20, 10, -t1 * 1.8 + 0.05, brass, dark, bg)
    gear(out, 72, 155, 26, 11, -t1 * (18 / 11) + 0.5 / 11, mixHex(bg, accent, 0.6), dark, bg)
    for (let i = 0; i < 60; i++) {
      const [x, y] = polar(120, 120, 106, i / 60)
      out.push(['e', x, y, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? fg : mixHex(bg, fg, 0.4)])
    }
    for (const [n, turn] of [['XII', 0], ['III', 0.25], ['VI', 0.5], ['IX', 0.75]] as const) {
      const [x, y] = polar(120, 120, 86, turn)
      text(out, n, x, y - 7, 2, fg)
    }
    if (opts.showDate) {
      rbox(out, 172, 158, 26, 20, 3, fg)
      text(out, pad2(t.d), 185, 161, 2, bg)
    }
    breguet(out, hourTurn, 56, 5, fg, bg)
    breguet(out, minuteTurn, 88, 4, fg, bg)
    if (secs) {
      out.push(['l', [polar(120, 120, -20, t.s / 60), polar(120, 120, 98, t.s / 60)], 2, accent])
      out.push(['e', ...polar(120, 120, -20, t.s / 60), 4, 4, accent])
    }
    out.push(['e', 120, 120, 6, 6, fg], ['e', 120, 120, 2, 2, accent])
  } else if (face === 'chrono') {
    for (let i = 0; i < 60; i++) {
      if (i % 5 === 0) out.push(['l', [polar(120, 120, 103, i / 60), polar(120, 120, 113, i / 60)], 3, fg])
      else {
        const [x, y] = polar(120, 120, 109, i / 60)
        out.push(['e', x, y, 1, 1, dim])
      }
    }
    const [nx, ny] = polar(120, 120, 86, 0)
    text(out, '12', nx, ny - 7, 2, fg)
    const ring = mixHex(bg, fg, 0.35)
    const face2 = mixHex(bg, fg, 0.07)
    const subs: [number, number][] = [[74, 120], [166, 120], [120, 166]]
    for (const [cx, cy] of subs) {
      out.push(['e', cx, cy, 28, 28, ring], ['e', cx, cy, 26, 26, face2])
      for (let i = 0; i < 12; i++) {
        const [x, y] = polar(cx, cy, 21, i / 12)
        out.push(['e', x, y, 1, 1, mixHex(bg, fg, 0.55)])
      }
    }
    if (secs) out.push(['l', [[74, 120], polar(74, 120, 20, t.s / 60)], 2, accent])
    out.push(['l', [[166, 120], polar(166, 120, 18, (t.h + t.m / 60) / 24)], 3, fg])
    if (opts.showDate) {
      text(out, WEEKDAYS[t.wd]!.toUpperCase(), 120, 153, 2, mixHex(bg, fg, 0.6))
      text(out, String(t.d), 120, 170, 2, accent)
    }
    for (const [cx, cy] of subs.slice(0, 2)) out.push(['e', cx, cy, 2, 2, fg])
    hand(out, hourTurn, 58, 12, 6, 3, fg)
    hand(out, minuteTurn, 92, 14, 5, 2, fg)
    out.push(['e', 120, 120, 6, 6, accent], ['e', 120, 120, 2, 2, bg])
  } else if (face === 'minimal') {
    for (let i = 0; i < 12; i++) {
      const [x, y] = polar(120, 120, 100, i / 12)
      const big = i % 3 === 0
      out.push(['e', x, y, big ? 5 : 3, big ? 5 : 3, i === 0 ? accent : big ? fg : mixHex(bg, fg, 0.45)])
    }
    if (opts.showDate) text(out, dateLine(t), 120, 158, 2, mixHex(bg, fg, 0.5))
    out.push(['l', [[120, 120], polar(120, 120, 52, hourTurn)], 12, fg])
    out.push(['l', [[120, 120], polar(120, 120, 82, minuteTurn)], 8, fg])
    if (secs) {
      const [x, y] = polar(120, 120, 100, t.s / 60)
      out.push(['e', x, y, 6, 6, accent])
    }
    out.push(['e', 120, 120, 9, 9, fg], ['e', 120, 120, 3, 3, accent])
  } else if (face === 'orbit') {
    for (const radius of [58, 92]) out.push(['e', 120, 120, radius + 1, radius + 1, dim], ['e', 120, 120, radius - 1, radius - 1, bg])
    if (secs)
      for (let i = 0; i < 60; i++) {
        const [x, y] = polar(120, 120, 110, i / 60)
        const lit = i <= t.s
        out.push(['e', x, y, i % 5 === 0 ? 3 : 2, i % 5 === 0 ? 3 : 2, lit ? (i % 5 === 0 ? accent : mixHex(bg, fg, 0.75)) : dim])
      }
    const label = `${opts.hour24 ? pad2(hh) : hh}:${pad2(t.m)}`
    text(out, label, 120, opts.showDate ? 103 : 110, 3, fg)
    if (opts.showDate) text(out, `${WEEKDAYS[t.wd]!.toUpperCase()} ${t.d}`, 120, 129, 2, mixHex(bg, fg, 0.5))
    const [hx, hy] = polar(120, 120, 58, hourTurn)
    out.push(['e', hx, hy, 13, 13, bg], ['e', hx, hy, 11, 11, fg], ['e', hx - 3, hy - 3, 3, 3, mixHex(fg, '#ffffff', 0.6)])
    const [mx, my] = polar(120, 120, 92, minuteTurn)
    out.push(['e', mx, my, 10, 10, bg], ['e', mx, my, 8, 8, accent])
  } else if (face === 'digital') {
    const w = 36
    const h = 70
    const th = 9
    const top = 86
    const digits = (opts.hour24 ? pad2(hh) : hh < 10 ? ` ${hh}` : String(hh)) + pad2(t.m)
    const xs = [22, 64, 138, 180]
    for (let i = 0; i < 4; i++) digit(out, digits[i]!, xs[i]!, top, w, h, th, 'hex', fg, dim)
    const colonOn = !secs || t.s % 2 === 0
    for (const y of [top + 20, top + h - 22]) out.push(['r', 116, y, 8, 8, colonOn ? fg : dim])
    if (opts.showDate) text(out, dateLine(t), 120, 56, 2, accent)
    if (!opts.hour24) text(out, pm ? 'PM' : 'AM', 120, 170, 2, mixHex(bg, fg, 0.6))
    if (secs)
      for (let i = 0; i < 60; i++) {
        const lit = i <= t.s
        out.push(['l', [polar(120, 120, 108, i / 60), polar(120, 120, 115, i / 60)], 3, lit ? (i === t.s ? accent : fg) : dim])
      }
  } else if (face === 'flip') {
    const tile = mixHex(bg, fg, 0.12)
    const digits = (opts.hour24 ? pad2(hh) : hh < 10 ? ` ${hh}` : String(hh)) + pad2(t.m)
    if (opts.showDate) text(out, dateLine(t), 120, 52, 2, mixHex(bg, fg, 0.6))
    for (const [k, x0] of [[0, 24], [1, 124]] as const) {
      rbox(out, x0, 78, 92, 86, 10, tile)
      const cx = x0 + 46
      digit(out, digits[k * 2]!, cx - 34, 93, 30, 56, 8, 'round', fg, null)
      digit(out, digits[k * 2 + 1]!, cx + 4, 93, 30, 56, 8, 'round', fg, null)
      // The hinge the leaves flip on.
      out.push(['r', x0, 120, 92, 2, bg])
    }
    if (!opts.hour24) text(out, pm ? 'PM' : 'AM', 70, 172, 2, mixHex(bg, fg, 0.6))
    if (secs) text(out, pad2(t.s), 170, 172, 2, accent)
  } else if (face === 'arcade') {
    const digits = (opts.hour24 ? pad2(hh) : hh < 10 ? ` ${hh}` : String(hh)) + pad2(t.m)
    const s = 7
    const xs = [32, 72, 134, 174]
    const top = 94
    for (let i = 0; i < 4; i++) text(out, digits[i]!, xs[i]! + 17, top, s, fg, 1)
    const colonOn = !secs || t.s % 2 === 0
    for (const y of [top + 12, top + 33]) out.push(['r', 117, y, s - 1, s - 1, colonOn ? accent : bg])
    if (opts.showDate) text(out, dateLine(t), 120, 62, 2, accent, 0)
    if (!opts.hour24) text(out, pm ? 'PM' : 'AM', 120, 160, 2, mixHex(bg, fg, 0.6))
    if (secs) {
      const lit = Math.floor(t.s / 5)
      for (let i = 0; i < 12; i++) out.push(['r', 54 + i * 11, opts.hour24 ? 166 : 184, 9, 9, i <= lit ? (i === lit ? accent : fg) : dim])
    }
  } else if (face === 'weather') {
    const step = secs ? t.s : 0
    const soft = mixHex(bg, fg, 0.6)
    const clockLine = `${opts.hour24 ? pad2(hh) : hh}:${pad2(t.m)}${opts.hour24 ? '' : pm ? ' PM' : ' AM'}`
    text(out, opts.showDate ? `${WEEKDAYS[t.wd]!.toUpperCase()} ${clockLine}` : clockLine, 120, 24, 2, soft)
    if (weather) {
      sky(out, weather.icon, 120, 88, 54, step, bg)
      bigTemp(out, weather.temp, 120, 134, 26, 48, 8, fg, bg)
      text(out, weatherWords[weather.icon], 120, 190, 2, accent)
      const hl = hiLo(weather)
      if (hl) text(out, hl, 120, 210, 2, soft)
    } else {
      cloud(out, 120, 88, 60, dim)
      text(out, '--', 120, 140, 5, dim)
      text(out, 'NO WEATHER', 120, 190, 2, soft)
    }
  } else if (face === 'skyclock') {
    const w = 30
    const h = 54
    const th = 8
    const top = 62
    const digits = (opts.hour24 ? pad2(hh) : hh < 10 ? ` ${hh}` : String(hh)) + pad2(t.m)
    const xs = [38, 76, 134, 172]
    if (opts.showDate) text(out, dateLine(t), 120, 38, 2, accent)
    for (let i = 0; i < 4; i++) digit(out, digits[i]!, xs[i]!, top, w, h, th, 'round', fg, null)
    const colonOn = !secs || t.s % 2 === 0
    if (colonOn) for (const y of [top + 16, top + h - 18]) out.push(['e', 120, y, 4, 4, accent])
    if (!opts.hour24) text(out, pm ? 'PM' : 'AM', 120, 124, 2, mixHex(bg, fg, 0.5))
    out.push(['r', 60, 141, 120, 2, mixHex(bg, fg, 0.15)])
    if (weather) {
      sky(out, weather.icon, 80, 172, 40, secs ? t.s : 0, bg)
      text(out, `${weather.temp}°`, 164, 152, 4, fg)
      const hl = hiLo(weather)
      if (hl) text(out, hl, 164, 186, 2, mixHex(bg, fg, 0.55))
    } else {
      cloud(out, 80, 170, 40, dim)
      text(out, '--', 164, 156, 4, dim)
    }
  } else {
    // Peekaboo: sleepy eyes over the time, blinking now and then.
    const blink = secs && t.s % 9 === 4
    for (const side of [-1, 1]) {
      const cx = 120 + side * 32
      if (blink) out.push(['l', [[cx - 14, 66], [cx + 14, 66]], 5, fg])
      else {
        out.push(['e', cx, 66, 15, 20, fg])
        // Heavy lids: the eyes are resting.
        out.push(['r', cx - 17, 44, 34, 18, bg])
      }
    }
    const w = 30
    const h = 54
    const th = 8
    const top = 98
    const digits = (opts.hour24 ? pad2(hh) : hh < 10 ? ` ${hh}` : String(hh)) + pad2(t.m)
    const xs = [38, 76, 134, 172]
    for (let i = 0; i < 4; i++) digit(out, digits[i]!, xs[i]!, top, w, h, th, 'round', fg, null)
    const colonOn = !secs || t.s % 2 === 0
    if (colonOn) for (const y of [top + 16, top + h - 18]) out.push(['e', 120, y, 4, 4, accent])
    const below = opts.showDate ? dateLine(t) + (opts.hour24 ? '' : pm ? ' PM' : ' AM') : opts.hour24 ? '' : pm ? 'PM' : 'AM'
    if (below) text(out, below, 120, 172, 2, mixHex(bg, fg, 0.5))
  }
  return out
}

/** The colours a clock is drawn in: its own, or the face's when the person picked "match the face". `own` is the clock face of your own, whose colours are yours too. */
export function clockPalette(key: string, matchFace: boolean, look: { eyeColor: string; backgroundColor: string; accentColor: string }, own?: ClockDesign | null): ClockPalette {
  if (!matchFace) return key === 'own' && own ? own.colors : clockFace(key).colors
  return { bg: look.backgroundColor, fg: look.eyeColor, accent: look.accentColor }
}
