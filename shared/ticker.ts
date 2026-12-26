// Something that runs for a while, on the robot's face: the stopwatch, a timer, a focus session,
// counting, breathing along. Built from the same plain shapes as the clock faces (shared/clock.ts):
// the portal draws them as they are here, firmware/ticker.py builds the same list on the robot, and a
// test compares the two. Only whole numbers go in, so both come to the same picture.
import type { ClockPalette, ClockShape } from './clock'
import { DIM, digit, polar, text } from './clock'
import { mixHex } from './color'
import { plainCapitals } from './playing'

/** Whether timers and the like are on its face. */
export const tickerModes = [
  { key: 'off', label: 'Never', blurb: 'It keeps its eyes on. The minutes on its chest are a setting of their own.' },
  { key: 'moment', label: 'For a moment', blurb: 'For a quarter of a minute when it starts, and again when you ask how long is left.' },
  { key: 'while', label: 'As long as it runs', blurb: 'Talking to it comes first, and a tap brings its eyes back. Ask how long is left to see it again.' },
] as const
export type TickerMode = (typeof tickerModes)[number]['key']
export const tickerModeKeys = tickerModes.map((m) => m.key) as [TickerMode, ...TickerMode[]]
export const TICKER_MOMENT = 15

export const tickerKinds = ['stopwatch', 'timer', 'focus', 'break', 'count', 'breathe', 'music'] as const
export type TickerKind = (typeof tickerKinds)[number]

export interface TickerCard {
  kind: TickerKind
  /** A word under the digits ("PASTA", "ROUND 2/4"), in the dial font's capitals. */
  label: string
  /** Seconds it takes from start to end; 0 when it has no end. */
  total: number
  /** Counting: the first number, and which way it goes. */
  from?: number
  down?: boolean
  /** On hold: the digits stand still. */
  paused?: boolean
}

export const LABEL_LETTERS = 11
/** A name for under the digits; what doesn't fit ends in dots. */
export function tickerLabel(name: string): string {
  const s = plainCapitals(name)
  return s.length > LABEL_LETTERS ? `${s.slice(0, LABEL_LETTERS - 2).trimEnd()}..` : s
}

/** Dots round the edge. */
const RING = 60
/** One breath, in quarter seconds: four seconds in, four out (as the square on its chest). */
const BREATH = 32

/** "0:07", "12:34", "1:02:03". */
export function tickerTime(s: number): string {
  const two = (n: number) => (n < 10 ? `0${n}` : String(n))
  const h = Math.floor(s / 3600)
  const m = Math.floor(s / 60) % 60
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** Which picture it is on: it is only drawn again when this changes. `ms`: how long it has been running. */
export const tickerStep = (card: TickerCard, ms: number): number => Math.floor(ms / (card.kind === 'breathe' ? 250 : 1000))

/** Big digits in a row, centred on the screen. */
export function digits(out: ClockShape[], s: string, cy: number, color: string) {
  const n = s.replace(/:/g, '').length
  const [w, h, t, gap, colon] = n <= 2 ? [52, 88, 13, 12, 0] : n <= 4 ? [34, 62, 10, 7, 12] : [21, 42, 7, 5, 8]
  const dots = s.length - n
  let x = 120 - Math.floor((n * w + dots * colon + (s.length - 1) * gap) / 2)
  const y = cy - Math.floor(h / 2)
  for (const ch of s) {
    if (ch === ':') {
      const r = Math.floor(t / 2)
      const cx = x + Math.floor(colon / 2)
      out.push(['e', cx, y + Math.floor(h / 3), r, r, color], ['e', cx, y + h - Math.floor(h / 3), r, r, color])
      x += colon + gap
    } else {
      digit(out, ch, x, y, w, h, t, 'round', color, null)
      x += w + gap
    }
  }
}

/** The little drawing above the digits. `tick`: it moves a bit with every second. */
function icon(out: ClockShape[], kind: TickerKind, tick: number, colors: ClockPalette, dim: string) {
  const { bg, fg, accent } = colors
  if (kind === 'stopwatch') {
    // A stopwatch: the button goes down on every other second, and its hand goes round.
    out.push(['r', 116, tick % 2 ? 31 : 29, 8, 8, accent])
    out.push(['e', 120, 52, 16, 16, fg], ['e', 120, 52, 12, 12, bg])
    out.push(['l', [[120, 52], polar(120, 52, 8, (tick % 8) / 8)], 3, accent])
  } else if (kind === 'timer') {
    // An hourglass: the sand is at the top, on its way, or at the bottom.
    const k = tick % 4
    out.push(['p', [[107, 34], [133, 34], [120, 51]], dim], ['p', [[107, 68], [133, 68], [120, 51]], dim])
    if (k < 3) out.push(['p', [[110 + k * 3, 37 + k * 4], [130 - k * 3, 37 + k * 4], [120, 50]], accent])
    if (k > 0) out.push(['p', [[110, 66], [130, 66], [120, 66 - k * 4]], accent])
    out.push(['l', [[105, 33], [135, 33]], 4, fg], ['l', [[105, 69], [135, 69]], 4, fg])
  } else if (kind === 'focus') {
    // A target, with its middle beating.
    out.push(['e', 120, 51, 18, 18, fg], ['e', 120, 51, 14, 14, bg], ['e', 120, 51, 9, 9, fg], ['e', 120, 51, 6, 6, bg])
    const r = tick % 2 ? 4 : 3
    out.push(['e', 120, 51, r, r, accent])
  } else if (kind === 'music') {
    // Two notes on a beam, bobbing along.
    const y = tick % 2 ? 2 : 0
    out.push(['e', 110, 64 + y, 6, 5, accent], ['e', 130, 60 + y, 6, 5, accent])
    out.push(['l', [[115, 63 + y], [115, 43 + y]], 3, accent], ['l', [[135, 59 + y], [135, 39 + y]], 3, accent], ['l', [[115, 43 + y], [135, 39 + y]], 5, accent])
  } else {
    // A cup, steaming.
    out.push(['e', 134, 57, 7, 7, fg], ['e', 134, 57, 4, 4, bg], ['r', 107, 49, 25, 17, fg], ['e', 119, 66, 12, 4, fg])
    const s = tick % 2 ? 2 : -2
    out.push(['l', [[114, 43], [114 + s, 38], [114, 33]], 3, accent], ['l', [[125, 43], [125 + s, 38], [125, 33]], 3, accent])
  }
}

/** The shapes on the screen when it has been running for `ms` thousandths of a second. */
export function tickerShapes(card: TickerCard, ms: number, colors: ClockPalette): ClockShape[] {
  const { bg, fg, accent } = colors
  const dim = mixHex(bg, fg, DIM)
  const soft = mixHex(bg, fg, 0.6)
  const out: ClockShape[] = [['r', 0, 0, 240, 240, bg]]
  const { kind, total } = card
  const step = tickerStep(card, ms)

  if (kind === 'breathe') {
    // A circle that grows while you breathe in and shrinks while you breathe out, inside the largest it gets.
    const at = step % BREATH
    const half = BREATH / 2
    const size = at < half ? at : BREATH - 1 - at
    const r = 40 + size * 3
    out.push(['e', 120, 120, 92, 92, dim], ['e', 120, 120, 89, 89, bg])
    out.push(['e', 120, 120, r, r, mixHex(bg, fg, 0.35)], ['e', 120, 120, r - 7, r - 7, fg])
    text(out, at < half ? 'IN' : 'OUT', 120, 110, 3, bg)
    // A dot for every breath, along the bottom.
    const breaths = Math.floor((total * 4) / BREATH)
    const gone = Math.floor(step / BREATH)
    for (let i = 0; i < breaths; i++) {
      const [x, y] = polar(120, 120, 107, (30 + (breaths - 1) * 1.5 - i * 3) / 60)
      out.push(['e', x, y, 4, 4, i <= gone ? accent : dim])
    }
    return out
  }

  const gone = total ? Math.min(step, total) : step
  // The ring: a minute of the stopwatch fills up a dot a second; anything with an end runs out.
  const up = kind === 'stopwatch' || kind === 'count'
  const lit = kind === 'stopwatch' ? step % RING : kind === 'count' ? Math.floor(((gone + 1) * RING) / total) : Math.ceil(((total - gone) * RING) / total)
  for (let i = 0; i < RING; i++) {
    const [x, y] = polar(120, 120, 111, i / RING)
    // (What runs out goes from twelve o'clock on, as a clock's hand would.)
    const on = kind === 'stopwatch' ? i <= lit : up ? i < lit : i >= RING - lit
    const r = i % 5 ? 2 : 3
    out.push(['e', x, y, on ? r + 1 : r, on ? r + 1 : r, on ? (card.paused ? soft : accent) : dim])
  }

  if (kind === 'count') {
    const i = Math.max(0, Math.min(step, total - 1))
    digits(out, String(card.down ? (card.from ?? 0) - i : (card.from ?? 0) + i), 120, fg)
    return out
  }

  // The hand that ticks: just inside the ring, a jump every second.
  if (!card.paused) {
    const turn = (kind === 'stopwatch' ? step % RING : gone % RING) / RING
    out.push(['l', [polar(120, 120, 90, turn), polar(120, 120, 103, turn)], 5, fg])
  }
  const left = total - gone
  const last = !up && !card.paused && left <= 10
  icon(out, kind, card.paused ? 0 : step, colors, dim)
  // The last ten seconds: the digits blink along.
  digits(out, tickerTime(up ? gone : left), 118, last && step % 2 ? accent : card.paused ? soft : fg)
  const label = card.paused ? 'PAUSED' : card.label
  if (label) text(out, label, 120, 166, 2, card.paused ? accent : soft)
  return out
}
