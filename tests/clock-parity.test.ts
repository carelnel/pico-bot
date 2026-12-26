// Every clock face is drawn twice: shared/clock.ts makes the portal's preview, firmware/clock.py the
// robot's screen. Both turn a time and the settings into a list of shapes, and here those lists are
// compared, shape for shape: all the faces, and clock faces of your own in many combinations.
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ClockDesign, ClockOptions, ClockTime } from '../shared/clock'
import { clockDials, clockFace, clockFaceKeys, clockHands, clockNumbers, clockPalette, clockSeconds, clockShapes, clockSlots, clockWords, defaultDesign, keysOf, showsWeather, textWidth } from '../shared/clock'
import { clockDesignSchema } from '../shared/settings'
import type { RobotWeather } from '../shared/weather'
import { findMicropython, makeRobot } from './firmware/bench'

const micropython = findMicropython()
const times: ClockTime[] = [
  { y: 2026, mo: 6, d: 12, h: 10, m: 9, s: 35, wd: 4 },
  { y: 2026, mo: 1, d: 3, h: 0, m: 0, s: 0, wd: 5 },
  { y: 2025, mo: 12, d: 31, h: 23, m: 59, s: 59, wd: 2 },
  { y: 2026, mo: 2, d: 9, h: 12, m: 31, s: 4, wd: 0 },
]
const weathers: (RobotWeather | null)[] = [null, { icon: 'rain', temp: -12, hi: 3, lo: -14, unit: 'C' } as RobotWeather, { icon: 'sun', temp: 31, hi: 33, lo: 19, unit: 'C' } as RobotWeather]

interface Job { face: string; t: ClockTime; opts: ClockOptions; weather: RobotWeather | null }
const jobs: Job[] = []
for (const face of clockFaceKeys)
  times.forEach((t, i) => {
    for (const on of [true, false]) jobs.push({ face, t, opts: { hour24: on, showSeconds: on || i % 2 === 0, showDate: on, own: defaultDesign }, weather: weathers[i % 3]! })
  })
// Every part of a clock face of your own beside every hand and every dial.
const designs: ClockDesign[] = []
let n = 0
const pick = <T>(list: readonly T[]): T => list[n % list.length]!
for (const dial of keysOf(clockDials))
  for (const hands of keysOf(clockHands))
    for (const numbers of keysOf(clockNumbers)) {
      n++
      designs.push({ dial, hands, numbers, seconds: pick(keysOf(clockSeconds)), above: pick(keysOf(clockSlots)), below: keysOf(clockSlots)[(n * 3 + 1) % clockSlots.length]!, words: 'DESK 4:20', colors: defaultDesign.colors })
    }
designs.forEach((own, i) => jobs.push({ face: 'own', t: times[i % 4]!, opts: { hour24: i % 3 !== 0, showSeconds: i % 5 !== 0, showDate: true, own }, weather: weathers[i % 3]! }))

const shapesOf = (j: Job) => clockShapes(j.face, j.t, j.opts, clockPalette(j.face, false, { eyeColor: '', backgroundColor: '', accentColor: '' }, j.opts.own), j.weather)

describe('clock faces', () => {
  it.skipIf(!micropython)('are the same shapes on the robot as in the portal', async () => {
    const dir = await makeRobot('http://127.0.0.1:1')
    const file = join(dir, 'script.json')
    writeFileSync(file, JSON.stringify(jobs.map((j) => ({ face: j.face, t: [j.t.y, j.t.mo, j.t.d, j.t.h, j.t.m, j.t.s, j.t.wd, 1], opts: j.opts, colors: j.opts.own && j.face === 'own' ? j.opts.own.colors : clockFace(j.face).colors, weather: j.weather }))))
    const r = spawnSync(micropython!, ['-X', 'heapsize=32M', join(import.meta.dirname, 'firmware', 'clocktrace.py'), file], { cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    const lines = r.stdout.split('\n').filter((l) => l.startsWith('SHAPES '))
    expect(lines.length, r.stderr.slice(-1500)).toBe(jobs.length)
    jobs.forEach((j, i) => expect(JSON.parse(lines[i]!.slice(7)), JSON.stringify(j)).toEqual(shapesOf(j)))
  }, 60_000)

  it('of your own stay on the round screen', () => {
    for (const j of jobs.filter((x) => x.face === 'own')) {
      for (const s of shapesOf(j).slice(1)) {
        const [x, y] = s[0] === 'e' ? [Math.abs(s[1] - 120) + (s[2] === 120 && s[1] === 120 ? 0 : s[3]), Math.abs(s[2] - 120)] : s[0] === 'r' ? [Math.max(120 - s[1], s[1] + s[3] - 120), Math.max(120 - s[2], s[2] + s[4] - 120)] : [0, 0]
        expect(Math.hypot(x, y), JSON.stringify([j.opts.own, s])).toBeLessThanOrEqual(122)
      }
    }
  })

  it('of your own take ten capitals and nothing the font lacks', () => {
    expect(clockWords('Acmé & Sons Ltd')).toBe('ACME SONS ')
    expect(textWidth('W'.repeat(10), 2)).toBeLessThanOrEqual(120)
    expect(clockDesignSchema.parse({ ...defaultDesign, words: 'hello, world' }).words).toBe('HELLO WORL')
  })

  it('of your own wear their own colours, or the face\'s', () => {
    const look = { eyeColor: '#111111', backgroundColor: '#222222', accentColor: '#333333' }
    const own = { ...defaultDesign, colors: { bg: '#000001', fg: '#000002', accent: '#000003' } }
    expect(clockPalette('own', false, look, own)).toEqual(own.colors)
    expect(clockPalette('own', true, look, own)).toEqual({ bg: '#222222', fg: '#111111', accent: '#333333' })
    expect(clockPalette('classic', false, look, own)).toEqual(clockFace('classic').colors)
    expect(showsWeather('own', { ...defaultDesign, above: 'weather' })).toBe(true)
    expect(showsWeather('own', defaultDesign)).toBe(false)
  })
})
