// A sketch: a small drawing that goes with an answer, on the robot's face in place of its eyes while
// it says it and a few seconds longer. A die that tumbles, a coin that lands, tonight's moon. It
// travels inside a card (shared/card.ts), whose words are there for a robot that can't draw it.
// Built from the same plain shapes as the clock faces (shared/clock.ts): the portal draws them as they
// are here, firmware/sketch.py builds the same list on the robot, and a test compares the two.
import type { ScreenCard } from './card'
import type { ClockPalette, ClockShape } from './clock'
import { DIM, polar, rbox, SKY, sun, text } from './clock'
import { mixHex } from './color'
import { plainCapitals, wrapName } from './playing'
import { digits, tickerLabel } from './ticker'

export const sketchKinds = ['dice', 'coin', 'hand', 'ball', 'guess', 'number', 'days', 'sun', 'moon', 'clock', 'water', 'score', 'alarm'] as const
export type SketchKind = (typeof sketchKinds)[number]

/** What it shows. What the numbers stand for depends on the kind; see `sketches` below. */
export interface Sketch {
  kind: SketchKind
  n: number
  of?: number
  from?: number
  label?: string
  lines?: string[]
}

/** One picture of the movement lasts this long; a slow robot leaves some out. */
export const SKETCH_MS = 125
/** How many of them it takes to come to rest. */
const REST: Record<SketchKind, number> = { dice: 11, coin: 12, hand: 7, ball: 13, guess: 8, number: 18, days: 8, sun: 10, moon: 10, clock: 8, water: 8, score: 4, alarm: 0 }

const GOLD = '#ffc531'
const GOLD_EDGE = '#c98a12'
const GOLD_DARK = '#7a5200'
const BALL = '#2b2f3d'
const WINDOW = '#2746c7'
const WHITE = '#ffffff'
const NIGHT = '#0a0f24'

/** Which picture it is on: it is only drawn again when this changes. An alarm clock goes on shaking. */
export const sketchStep = (s: Sketch, ms: number): number => {
  const step = Math.floor(ms / SKETCH_MS)
  return s.kind === 'alarm' ? step % 4 : Math.min(step, REST[s.kind])
}

const PIPS = [[], [[0, 0]], [[-1, -1], [1, 1]], [[-1, -1], [0, 0], [1, 1]], [[-1, -1], [1, -1], [-1, 1], [1, 1]], [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]] as const
const HOPS = [30, 20, 8, 0, 10, 16, 10, 0, 5, 2, 0, 0]
const HANDS = ['ROCK', 'PAPER', 'SCISSORS']

function dice(out: ClockShape[], s: Sketch, step: number, { bg, fg }: ClockPalette, dim: string) {
  const rest = REST.dice - step
  const cx = 120 - 3 * rest
  const cy = 116 - HOPS[step]!
  const turn = -rest * 0.08
  out.push(['e', cx, 200, 56 - HOPS[step]!, 6, dim])
  // A square with round corners, whichever way it is turned.
  const body: [number, number][] = []
  const round: [number, number][] = []
  for (let i = 0; i < 4; i++) {
    const t = turn + (i * 2 + 1) / 8
    const [x, y] = polar(cx, cy, 64, t)
    round.push([x, y])
    body.push(polar(x, y, 14, t - 0.125), polar(x, y, 14, t + 0.125))
  }
  out.push(['p', body, fg])
  for (const [x, y] of round) out.push(['e', x, y, 14, 14, fg])
  // (On its way it shows any side, and never the same one twice in a row.)
  const side = rest ? ((s.n + step) % 6) + 1 : s.n
  const cos = Math.cos(turn * 2 * Math.PI)
  const sin = Math.sin(turn * 2 * Math.PI)
  for (const [px, py] of PIPS[side]!) {
    const x = px * 29
    const y = py * 29
    out.push(['e', Math.floor(cx + x * cos - y * sin + 0.5), Math.floor(cy + x * sin + y * cos + 0.5), 9, 9, bg])
  }
}

function coin(out: ClockShape[], s: Sketch, step: number, { fg }: ClockPalette) {
  const ry = [76, 58, 30, 7, 30, 58][step % 6]!
  const cy = 106 - [0, 8, 14, 18, 20, 20, 18, 16, 14, 10, 6, 2, 0][step]!
  out.push(['e', 120, cy + 7, 76, ry, GOLD_EDGE], ['r', 44, cy, 153, 7, GOLD_EDGE], ['e', 120, cy, 76, ry, GOLD])
  if (ry < 58) return
  const inner = ry - 8
  out.push(['e', 120, cy, 68, inner, GOLD_EDGE], ['e', 120, cy, 64, inner - 4, GOLD])
  if (ry < 76) return
  // Heads is a robot's head, tails a star. (Halfway it is seen from the other side.)
  if (step ? s.n : !s.n) {
    out.push(['e', 98, cy - 12, 11, 19, GOLD_DARK], ['e', 142, cy - 12, 11, 19, GOLD_DARK])
    out.push(['l', [[98, cy + 26], [108, cy + 33], [120, cy + 36], [132, cy + 33], [142, cy + 26]], 7, GOLD_DARK])
  } else {
    const star: [number, number][] = []
    for (let i = 0; i < 10; i++) star.push(polar(120, cy, i % 2 ? 19 : 46, i / 10))
    out.push(['p', star, GOLD_DARK])
  }
  if (step === REST.coin) text(out, s.n ? 'HEADS' : 'TAILS', 120, 203, 2, fg)
}

function hand(out: ClockShape[], s: Sketch, step: number, { bg, fg }: ClockPalette) {
  // Three shakes of a fist, and there it is.
  const done = step === REST.hand
  const shape = done ? s.n : 0
  const dy = done || step % 2 ? 0 : -14
  const y = (v: number) => v + dy
  const back = mixHex(bg, fg, 0.72)
  rbox(out, 97, y(150), 46, 46, 8, back)
  if (shape === 1) out.push(['l', [[94, y(158)], [58, y(122)]], 17, fg])
  rbox(out, 80, y(112), 80, 62, 16, fg)
  const xs = [90, 110, 130, 150]
  const tips = shape === 1 ? [[82, 56], [107, 42], [134, 44], [160, 62]] : shape === 2 ? [[76, 48], [136, 46], null, null] : [null, null, null, null]
  // (Of a pair of scissors the two fingers in use are the ones next to the thumb.)
  tips.forEach((tip, i) => {
    if (tip) out.push(['l', [[xs[i]!, y(122)], [tip[0]!, y(tip[1]!)]], 17, fg])
    else out.push(['l', [[xs[i]!, y(106)], [xs[i]!, y(134)]], 18, shape ? back : fg])
  })
  if (shape !== 1) {
    if (!shape) for (const x of [100, 120, 140]) out.push(['l', [[x, y(102)], [x, y(136)]], 3, bg])
    out.push(['l', [[86, y(156)], [128, y(150)]], 23, bg], ['l', [[86, y(156)], [128, y(150)]], 17, fg])
  }
  if (done) text(out, HANDS[s.n]!, 120, 206, 2, fg)
}

function ball(out: ClockShape[], s: Sketch, step: number, { bg, fg }: ClockPalette) {
  const shaking = step < 10
  const dx = shaking ? [0, 7, 10, 7, 0, -7, -10, -7][step % 8]! : 0
  const cx = 120 + dx
  out.push(['e', cx, 120, 104, 104, mixHex(bg, fg, 0.35)], ['e', cx, 120, 101, 101, BALL])
  if (shaking) {
    out.push(['e', cx - 48, 62, 14, 9, mixHex(BALL, WHITE, 0.3)], ['e', cx, 118, 46, 46, WHITE])
    text(out, '8', cx + 1, 97, 6, BALL)
    return
  }
  // The answer comes floating up behind its window.
  const near = (step - 9) / 4
  out.push(['e', 120, 120, 84, 84, '#000000'], ['e', 120, 120, 80, 80, mixHex('#000000', WINDOW, near)])
  const lines = s.lines ?? []
  lines.forEach((line, i) => text(out, line, 120, 113 - (lines.length - 1) * 11 + i * 22, 2, mixHex('#000000', WHITE, near)))
}

/** A tick, for something that is right. */
function tick(out: ClockShape[], cx: number, cy: number, size: number, w: number, color: string) {
  out.push(['l', [[cx - size, cy], [cx - Math.floor(size / 3), cy + Math.floor((size * 2) / 3)], [cx + size, cy - Math.floor((size * 2) / 3)]], w, color])
}

function guess(out: ClockShape[], s: Sketch, step: number, { fg, accent }: ClockPalette) {
  const up = s.of ?? 0
  if (up) {
    // It hops the way you should go.
    const hop = step % 4 === 1 || step % 4 === 2 ? -up * 8 : 0
    const at = (dy: number) => 92 + hop - up * dy
    out.push(['p', [[120, at(56)], [178, at(-2)], [62, at(-2)]], accent])
    out.push(['r', 98, up > 0 ? at(-1) : at(-1) - 44, 45, 44, accent])
  } else tick(out, 120, 88, 40 + Math.min(step, 4) * 2, 16, accent)
  text(out, String(s.n), 120, 164, 5, fg)
}

function number(out: ClockShape[], s: Sketch, step: number, { fg, accent }: ClockPalette, dim: string) {
  // Every digit rolls, and they stop one after the other.
  const str = String(s.n)
  let shown = ''
  for (let i = 0; i < str.length; i++) {
    const stops = 8 + Math.floor((10 * (i + 1)) / str.length)
    shown += step >= stops ? str[i] : String((step * 3 + i * 7 + 1) % 10)
  }
  digits(out, shown, 120, fg)
  const lit = step === REST.number
  for (const y of [48, 192]) out.push(['l', [[72, y], [168, y]], 6, lit ? accent : dim])
}

function days(out: ClockShape[], s: Sketch, step: number, { bg, fg, accent }: ClockPalette) {
  // A calendar with a leaf for every day: the last few are torn off.
  const shown = s.n + Math.max(0, 3 - Math.floor(step / 2))
  rbox(out, 52, 48, 136, 140, 12, fg)
  rbox(out, 52, 48, 136, 36, 12, accent)
  out.push(['r', 52, 70, 136, 14, accent])
  for (const x of [84, 156]) out.push(['l', [[x, 40], [x, 54]], 7, mixHex(bg, fg, 0.6)])
  text(out, shown === 1 ? 'DAY' : 'DAYS', 120, 62, 2, bg)
  digits(out, String(shown), 135, bg)
  if (s.label) text(out, s.label, 120, 201, 2, fg)
}

function sunPath(out: ClockShape[], s: Sketch, step: number, { bg, fg }: ClockPalette, dim: string) {
  // The day as an arch over the horizon, with the sun where it is at that time.
  const rise = s.from ?? 360
  const set = s.of ?? 1080
  const at = Math.max(0, Math.min(1, (s.n - rise) / Math.max(1, set - rise)))
  for (let i = 1; i < 12; i++) {
    const [x, y] = polar(120, 146, 82, (i / 12 - 0.5) / 2)
    out.push(['e', x, y, 2, 2, fg])
  }
  const rest = REST.sun - step
  let x: number, y: number
  if (at === 0) [x, y] = [38, 146 + rest * 4]
  else if (at === 1) [x, y] = [202, 146 - rest * 4]
  else [x, y] = polar(120, 146, 82, ((at * step) / REST.sun - 0.5) / 2)
  sun(out, x, y, 46, step)
  out.push(['r', 0, 147, 240, 93, bg], ['r', 6, 146, 228, 3, dim])
  text(out, (s.lines ?? [])[0] ?? '', 120, 162, 4, fg)
  if (s.label) text(out, s.label, 120, 200, 2, mixHex(bg, fg, 0.6))
}

const CRATERS = [[-30, -34, 13], [26, -8, 17], [-20, 30, 10], [34, 40, 8], [-46, 6, 8]] as const

function moon(out: ClockShape[], s: Sketch, step: number) {
  // It waxes and wanes on its way to tonight. `from` is 1 in the southern half of the world, where it is the other way round.
  const k = (s.n * step) / REST.moon / 1000
  const side = (k < 0.5 ? 1 : -1) * (s.from ? -1 : 1)
  const edge = Math.cos(2 * Math.PI * k)
  // (Always at night, whatever colour its face has.)
  out.push(['r', 0, 0, 240, 240, NIGHT])
  for (const [x, y] of [[24, 84], [40, 172], [212, 120], [196, 44], [206, 176], [58, 30]] as const) out.push(['e', x, y, 2, 2, WHITE])
  const R = 82
  out.push(['e', 120, 106, R, R, mixHex(NIGHT, SKY.moon, 0.16)])
  const lit: [number, number][] = []
  const N = 24
  // Down along the rim, and back up along the line between light and dark.
  for (let i = 0; i <= N; i++) {
    const a = (Math.PI * i) / N
    lit.push([Math.floor(120 + side * R * Math.sin(a) + 0.5), Math.floor(106 - R * Math.cos(a) + 0.5)])
  }
  for (let i = N; i >= 0; i--) {
    const a = (Math.PI * i) / N
    lit.push([Math.floor(120 + side * edge * R * Math.sin(a) + 0.5), Math.floor(106 - R * Math.cos(a) + 0.5)])
  }
  out.push(['p', lit, SKY.moon])
  for (const [dx, dy, r] of CRATERS) if (side * dx - r - 3 > edge * R) out.push(['e', 120 + dx, 106 + dy, r, r, mixHex(SKY.moon, NIGHT, 0.18)])
  text(out, `${s.of ?? 0}%`, 120, 200, 3, SKY.moon)
}

function city(out: ClockShape[], s: Sketch, step: number, { bg, fg, accent }: ClockPalette) {
  // Light by day and dark by night, with the hands on their way there.
  const day = s.n >= 360 && s.n < 1080
  const face = day ? fg : mixHex(bg, fg, 0.12)
  const ink = day ? bg : fg
  out.push(['e', 120, 104, 88, 88, day ? mixHex(bg, fg, 0.5) : fg], ['e', 120, 104, 83, 83, face])
  for (let i = 0; i < 12; i++) out.push(['l', [polar(120, 104, i % 3 ? 73 : 67, i / 12), polar(120, 104, 77, i / 12)], i % 3 ? 3 : 5, ink])
  const m = Math.floor(((s.n % 720) * step) / REST.clock)
  out.push(['l', [[120, 104], polar(120, 104, 42, m / 720)], 9, ink], ['l', [[120, 104], polar(120, 104, 62, (m % 60) / 60)], 6, ink])
  out.push(['e', 120, 104, 7, 7, accent])
  if (s.label) text(out, s.label, 120, 204, 2, fg)
}

function water(out: ClockShape[], s: Sketch, step: number, { fg }: ClockPalette, dim: string) {
  const of = Math.max(1, s.of ?? 8)
  const now = Math.min(s.n, of)
  const had = Math.max(0, Math.min(s.from ?? s.n, of))
  // The glass is 112 pixels deep and a little narrower at the bottom.
  const deep = Math.floor((100 * (had * (REST.water - step) + now * step)) / (of * REST.water))
  const slope = (y: number) => Math.floor((144 - y) / 8)
  if (deep) {
    const top = 144 - deep
    const ripple = step === REST.water ? 0 : step % 2 ? 3 : -3
    out.push(['p', [[86 - slope(top), top + ripple], [154 + slope(top), top - ripple], [154, 144], [86, 144]], SKY.rain])
  }
  for (let i = 1; i < of; i++) {
    const y = 144 - Math.floor((100 * i) / of)
    out.push(['r', 154 + slope(y) - 12, y - 1, 12, 2, dim])
  }
  out.push(['l', [[72, 32], [86, 146], [154, 146], [168, 32]], 7, fg])
  text(out, `${s.n}/${of}`, 120, 163, 4, fg)
  text(out, 'GLASSES', 120, 202, 2, SKY.rain)
}

function score(out: ClockShape[], s: Sketch, step: number, { bg, fg, accent }: ClockPalette, dim: string) {
  const of = s.of ?? 0
  const grow = Math.min(step, 4)
  if (s.from === 1) tick(out, 120, 42, 10 + grow * 2, 8, accent)
  else if (s.from === 0) {
    const d = 6 + grow * 2
    out.push(['l', [[120 - d, 42 - d], [120 + d, 42 + d]], 8, dim], ['l', [[120 - d, 42 + d], [120 + d, 42 - d]], 8, dim])
  } else {
    const star: [number, number][] = []
    for (let i = 0; i < 10; i++) star.push(polar(120, 44, i % 2 ? 4 + grow : 10 + grow * 3, i / 10))
    out.push(['p', star, GOLD])
  }
  digits(out, String(s.n), 117, fg)
  text(out, `OF ${of}`, 120, 172, 2, mixHex(bg, fg, 0.6))
  if (of <= 10) for (let i = 0; i < of; i++) out.push(['e', 120 - (of - 1) * 8 + i * 16, 203, i < s.n ? 6 : 4, i < s.n ? 6 : 4, i < s.n ? accent : dim])
}

function alarm(out: ClockShape[], s: Sketch, step: number, { bg, fg, accent }: ClockPalette) {
  const cx = 120 + [0, 5, 0, -5][step]!
  out.push(['l', [[cx - 40, 170], [cx - 52, 190]], 10, fg], ['l', [[cx + 40, 170], [cx + 52, 190]], 10, fg])
  out.push(['e', cx - 40, 66, 26, 24, accent], ['e', cx + 40, 66, 26, 24, accent])
  out.push(['l', [[cx, 62], [cx + [0, 10, 0, -10][step]!, 40]], 6, fg])
  out.push(['e', cx, 126, 68, 68, bg], ['e', cx, 126, 64, 64, fg], ['e', cx, 126, 56, 56, bg])
  text(out, (s.lines ?? [])[0] ?? '', cx, 116, 3, fg)
  // The noise it makes.
  if (step % 2) for (const side of [-1, 1]) out.push(['l', [[120 + side * 88, 96], [120 + side * 100, 88]], 5, accent], ['l', [[120 + side * 92, 116], [120 + side * 106, 116]], 5, accent])
  if (s.label) text(out, s.label, 120, 204, 2, fg)
}

const draw: Record<SketchKind, (out: ClockShape[], s: Sketch, step: number, colors: ClockPalette, dim: string) => void> = { dice, coin, hand, ball, guess, number, days, sun: sunPath, moon, clock: city, water, score, alarm }

/** The shapes on the screen when it has been up for `ms` thousandths of a second. */
export function sketchShapes(s: Sketch, ms: number, colors: ClockPalette): ClockShape[] {
  const out: ClockShape[] = [['r', 0, 0, 240, 240, colors.bg]]
  draw[s.kind](out, s, sketchStep(s, ms), colors, mixHex(colors.bg, colors.fg, DIM))
  return out
}

// --- one for each answer ---------------------------------------------------------------------------

const card = (sketch: Sketch, title: string, line: string, seconds: number): ScreenCard => ({ title: title.slice(0, 10), lines: [line.slice(0, 12)], seconds, sketch })
const MOVE = 1.5 // seconds a movement takes: with that much more, there is time to see how it ends

/** What the magic eight ball says, short enough for its window. */
export function ballLines(answer: string): string[] {
  const words = plainCapitals(answer.replace(/[.!]+/g, ' '))
  // (Three short lines are what fits in a round window.)
  const lines = wrapName(words, 10, 9)
  if (lines.length <= 3 && !lines.some((l) => l.endsWith('..'))) return lines
  if (/\b(again|later|cannot|can't|better not|unclear|hazy|maybe|perhaps|who knows|not sure)\b/i.test(answer)) return ['MAYBE']
  if (/\b(no|not|nope|never|don't|won't|doubtful|unlikely)\b/i.test(answer)) return ['NO']
  if (/\b(yes|yep|certain|certainly|sure|surely|definitely|absolutely|without a doubt|good)\b/i.test(answer)) return ['YES']
  return ['MAYBE']
}

export const sketches = {
  /** n: 1 to 6. */
  dice: (n: number) => card({ kind: 'dice', n }, 'DICE', String(n), MOVE + 3),
  coin: (heads: boolean) => card({ kind: 'coin', n: heads ? 1 : 0 }, 'COIN', heads ? 'HEADS' : 'TAILS', MOVE + 3),
  hand: (name: string) => card({ kind: 'hand', n: ['rock', 'paper', 'scissors'].indexOf(name) }, '', name.toUpperCase(), MOVE + 2),
  ball: (answer: string) => {
    const lines = ballLines(answer)
    return { title: '', lines, seconds: MOVE + 4, sketch: { kind: 'ball', n: 0, lines } } satisfies ScreenCard
  },
  /** of: 1 higher, -1 lower, 0 that's it. */
  guess: (n: number, of: 1 | 0 | -1) => card({ kind: 'guess', n, of }, '', of > 0 ? 'HIGHER' : of ? 'LOWER' : String(n), 4),
  /** Up to six digits; more are only said. */
  number: (n: number) => (Number.isInteger(n) && n >= 0 && n <= 999_999 ? card({ kind: 'number', n }, '', String(n), MOVE + 3) : undefined),
  days: (n: number, what: string) => (n >= 1 && n <= 9996 ? card({ kind: 'days', n, label: tickerLabel(what) }, n === 1 ? 'DAY' : 'DAYS', String(n), 6) : undefined),
  /** Minutes of the day: the moment itself, and when the sun rises and sets. `line` is what to read under it. */
  sun: (n: number, from: number, of: number, label: string, line: string) => card({ kind: 'sun', n, from, of, label: plainCapitals(label), lines: [plainCapitals(line)] }, label, line, 6),
  /** phase: 0 is new, 0.5 full, up to 1. */
  moon: (phase: number, lit: number, south: boolean) => card({ kind: 'moon', n: Math.min(999, Math.round(phase * 1000)), of: lit, from: south ? 1 : 0 }, 'MOON', `${lit}%`, 7),
  /** n: minutes since midnight over there. */
  clock: (n: number, where: string, line: string) => card({ kind: 'clock', n, label: tickerLabel(where) }, tickerLabel(where), line, 7),
  water: (n: number, from: number, of = 8) => (n <= 99 ? card({ kind: 'water', n, of, from }, 'WATER', `${n}/${of}`, 6) : undefined),
  /** right: how the last answer was; leave it out for the score by itself. */
  score: (n: number, of: number, right?: boolean) => (of <= 999 ? card({ kind: 'score', n, of, ...(right === undefined ? {} : { from: right ? 1 : 0 }) }, 'SCORE', `${n}/${of}`, 5) : undefined),
  alarm: (time: string, what: string) => card({ kind: 'alarm', n: 0, lines: [time], label: tickerLabel(what) }, 'ALARM', time, 20),
}

/** In words, for who can't see it. */
export function sketchWords(s: Sketch): string {
  switch (s.kind) {
    case 'dice': return `A die showing ${s.n}`
    case 'coin': return `A coin showing ${s.n ? 'heads' : 'tails'}`
    case 'hand': return `A hand showing ${HANDS[s.n]!.toLowerCase()}`
    case 'ball': return `A magic eight ball: ${(s.lines ?? []).join(' ').toLowerCase()}`
    case 'guess': return s.of ? `An arrow ${s.of > 0 ? 'up' : 'down'}, and ${s.n}` : `${s.n}, right`
    case 'number': return `The number ${s.n}`
    case 'days': return `A calendar: ${s.n} ${s.n === 1 ? 'day' : 'days'}${s.label ? ` (${s.label.toLowerCase()})` : ''}`
    case 'sun': return `The sun on its way: ${s.label?.toLowerCase() ?? ''} ${(s.lines ?? [])[0] ?? ''}`
    case 'moon': return `The moon, ${s.of ?? 0}% lit`
    case 'clock': return `A clock: ${s.label?.toLowerCase() ?? ''}`
    case 'water': return `A glass of water: ${s.n} of ${s.of}`
    case 'score': return `The score: ${s.n} of ${s.of}`
    case 'alarm': return `An alarm clock ringing: ${(s.lines ?? [])[0] ?? ''}`
  }
}
