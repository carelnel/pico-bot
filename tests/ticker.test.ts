// The stopwatch, a timer, a focus session, counting and breathing on the robot's face: the portal and
// the robot must show the same thing, and it must fit the round screen.
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ClockShape } from '../shared/clock'
import { commandSchema } from '../shared/protocol'
import type { TickerCard } from '../shared/ticker'
import { tickerLabel, tickerShapes, tickerTime } from '../shared/ticker'
import { findMicropython, makeRobot } from './firmware/bench'

const micropython = findMicropython()
const cards: TickerCard[] = [
  { kind: 'stopwatch', label: '', total: 0 },
  { kind: 'timer', label: '', total: 60 },
  { kind: 'timer', label: tickerLabel('sourdough bread'), total: 5400 },
  { kind: 'timer', label: 'EGGS +2', total: 7 },
  { kind: 'focus', label: 'ROUND 2/4', total: 1500 },
  { kind: 'focus', label: 'FOCUS', total: 1500, paused: true },
  { kind: 'break', label: 'BREAK', total: 300 },
  { kind: 'music', label: 'MUSIC', total: 1800 },
  { kind: 'count', label: '', total: 10, from: 1 },
  { kind: 'count', label: '', total: 100, from: 99, down: true },
  { kind: 'breathe', label: '', total: 56 },
]
const times = [0, 250, 999, 1000, 3100, 7750, 9000, 29_400, 50_001, 59_999, 60_000, 65_250, 299_000, 754_000, 1_500_000, 3_599_999, 3_723_000, 45_296_000, 300_000_000]
const colors = [{ bg: '#0b0f18', fg: '#93e3fb', accent: '#ff6b9a' }, { bg: '#f4efe6', fg: '#2d2a32', accent: '#ff7a45' }]
const jobs = cards.flatMap((card) => times.flatMap((ms) => colors.map((c) => ({ card, ms, colors: c }))))

/** Every corner of a shape, for seeing whether it is on the round glass. */
const corners = (s: ClockShape): [number, number][] =>
  s[0] === 'r' ? [[s[1], s[2]], [s[1] + s[3], s[2]], [s[1], s[2] + s[4]], [s[1] + s[3], s[2] + s[4]]]
    : s[0] === 'e' ? [[s[1] - s[3], s[2]], [s[1] + s[3], s[2]], [s[1], s[2] - s[4]], [s[1], s[2] + s[4]]]
      : s[1]

describe('what is running, on its face', () => {
  it.skipIf(!micropython)('is the same shapes on the robot as in the portal', async () => {
    const dir = await makeRobot('http://127.0.0.1:1')
    const file = join(dir, 'script.json')
    writeFileSync(file, JSON.stringify(jobs))
    const r = spawnSync(micropython!, ['-X', 'heapsize=16M', join(import.meta.dirname, 'firmware', 'tickertrace.py'), file], { cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    const lines = r.stdout.split('\n').filter((l) => l.startsWith('SHAPES '))
    expect(lines.length, r.stderr.slice(-1500)).toBe(jobs.length)
    jobs.forEach((j, i) => expect(JSON.parse(lines[i]!.slice(7)), JSON.stringify(j)).toEqual(tickerShapes(j.card, j.ms, j.colors)))
  })

  it('fits the round screen, with the digits clear of the ring', () => {
    for (const { card, ms, colors: c } of jobs) {
      const [, ...shapes] = tickerShapes(card, ms, c)
      for (const s of shapes) for (const [x, y] of corners(s)) expect(Math.hypot(x - 120, y - 120), JSON.stringify([card, ms, s])).toBeLessThanOrEqual(119)
    }
    // (A stopwatch of a day and more has six digits: the widest there is.)
    const wide = tickerShapes(cards[0]!, 45_296_000, colors[0]!).filter((s) => s[0] === 'l' && s[2] === 7)
    for (const s of wide) for (const [x, y] of corners(s)) expect(Math.hypot(x - 120, y - 120)).toBeLessThanOrEqual(104)
  })

  it('moves with every second, and stands still on hold', () => {
    const at = (card: TickerCard, ms: number) => JSON.stringify(tickerShapes(card, ms, colors[0]!))
    for (const card of cards.slice(0, 5)) expect(at(card, 2000)).not.toBe(at(card, 3000))
    expect(at(cards[0]!, 2000)).toBe(at(cards[0]!, 2900))
    expect(at(cards[10]!, 2000)).not.toBe(at(cards[10]!, 2250))
  })

  it('writes times and names the way they fit', () => {
    expect([0, 7, 754, 3723].map(tickerTime)).toEqual(['0:00', '0:07', '12:34', '1:02:03'])
    expect(tickerLabel('crème brûlée')).toBe('CREME BRU..')
    expect(tickerLabel('pasta')).toBe('PASTA')
  })

  it('is only sent whole', () => {
    expect(commandSchema.safeParse({ type: 'ticker', on: true }).success).toBe(false)
    expect(commandSchema.safeParse({ type: 'ticker', on: true, kind: 'timer', label: '' }).success).toBe(false)
    expect(commandSchema.safeParse({ type: 'ticker', on: true, kind: 'stopwatch', label: '', total: 0, began: Date.now() }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'ticker', on: false }).success).toBe(true)
  })
})
