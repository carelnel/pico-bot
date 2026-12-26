// The drawings that go with an answer (a die, a coin, tonight's moon): the portal and the robot must
// show the same thing, and it must fit the round screen.
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ClockShape } from '../shared/clock'
import { commandSchema } from '../shared/protocol'
import { defaultReplies } from '../shared/replies'
import type { Sketch } from '../shared/sketch'
import { ballLines, SKETCH_MS, sketches, sketchKinds, sketchShapes, sketchWords } from '../shared/sketch'
import { findMicropython, makeRobot } from './firmware/bench'

const micropython = findMicropython()
const cards = [
  ...[1, 2, 3, 4, 5, 6].map(sketches.dice),
  sketches.coin(true), sketches.coin(false),
  ...['rock', 'paper', 'scissors'].map(sketches.hand),
  ...['It is certain.', 'Better not tell you now.', 'Oh, I would not bet the farm on that one, my friend.'].map(sketches.ball),
  sketches.guess(50, 1), sketches.guess(7, -1), sketches.guess(100, 0),
  ...[0, 7, 42, 805, 4711, 999_999].map((n) => sketches.number(n)!),
  sketches.days(1, 'Friday')!, sketches.days(24, 'Christmas')!, sketches.days(364, 'my aunt\'s birthday')!, sketches.days(9996, '')!,
  sketches.sun(312, 312, 1204, 'Sunrise', '5:12'), sketches.sun(1204, 312, 1204, 'Sunset', '8:04 PM'), sketches.sun(700, 312, 1204, 'Daylight', '14H 52M'), sketches.sun(60, 312, 1204, 'Daylight', '14H 52M'),
  ...[0, 0.03, 0.12, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 0.999].flatMap((k) => [sketches.moon(k, 100, false), sketches.moon(k, 7, true)]),
  sketches.clock(0, 'Tokyo', '0:00'), sketches.clock(615, 'Rio de Janeiro', '10:15'), sketches.clock(1439, 'Los Angeles', '11:59 PM'),
  sketches.water(0, 0)!, sketches.water(1, 0)!, sketches.water(5, 3)!, sketches.water(8, 7)!, sketches.water(12, 11)!,
  sketches.score(3, 5, true)!, sketches.score(0, 1, false)!, sketches.score(10, 10)!, sketches.score(37, 120)!,
  sketches.alarm('7:00', ''), sketches.alarm('10:30', 'Take the bread out'),
]
const all: Sketch[] = cards.map((c) => c.sketch!)
const colors = [{ bg: '#0b0f18', fg: '#93e3fb', accent: '#ff6b9a' }, { bg: '#f4efe6', fg: '#2d2a32', accent: '#ff7a45' }]
const jobs = all.flatMap((sketch) => Array.from({ length: 20 }, (_, i) => ({ sketch, ms: i * SKETCH_MS + (i % 3) * 40, colors: colors[i % 2]! })))

const corners = (s: ClockShape): [number, number][] =>
  s[0] === 'r' ? [[s[1], s[2]], [s[1] + s[3], s[2]], [s[1], s[2] + s[4]], [s[1] + s[3], s[2] + s[4]]]
    : s[0] === 'e' ? [[s[1] - s[3], s[2]], [s[1] + s[3], s[2]], [s[1], s[2] - s[4]], [s[1], s[2] + s[4]]]
      : s[1]

describe('drawings with an answer', () => {
  it('has one of every kind to look at', () => expect(new Set(all.map((s) => s.kind))).toEqual(new Set(sketchKinds)))

  it.skipIf(!micropython)('are the same shapes on the robot as in the portal', async () => {
    const dir = await makeRobot('http://127.0.0.1:1')
    const file = join(dir, 'script.json')
    writeFileSync(file, JSON.stringify(jobs))
    const r = spawnSync(micropython!, ['-X', 'heapsize=16M', join(import.meta.dirname, 'firmware', 'sketchtrace.py'), file], { cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    const lines = r.stdout.split('\n').filter((l) => l.startsWith('SHAPES '))
    expect(lines.length, r.stderr.slice(-1500)).toBe(jobs.length)
    jobs.forEach((j, i) => expect(JSON.parse(lines[i]!.slice(7)), JSON.stringify(j)).toEqual(sketchShapes(j.sketch, j.ms, j.colors)))
  })

  it('fit the round screen', () => {
    for (const { sketch, ms, colors: c } of jobs) {
      const [, ...shapes] = sketchShapes(sketch, ms, c)
      // (The ground runs from edge to edge, and hides a sun that isn't up. A night sky fills the screen.)
      const hidden = (s: ClockShape) => (s[0] === 'r' && s[3] > 200) || (sketch.kind === 'sun' && s[s.length - 1] === '#ffc531' && corners(s).some(([, y]) => y > 147))
      for (const s of shapes) if (!hidden(s)) for (const [x, y] of corners(s)) expect(Math.hypot(x - 120, y - 120), JSON.stringify([sketch, ms, s])).toBeLessThanOrEqual(120)
    }
  })

  it('move, and come to rest within three seconds', () => {
    const at = (s: Sketch, ms: number) => JSON.stringify(sketchShapes(s, ms, colors[0]!))
    for (const s of all) {
      if (s.kind === 'alarm') expect(at(s, 60_000)).not.toBe(at(s, 60_000 + SKETCH_MS))
      else expect(at(s, 3000), s.kind).toBe(at(s, 60_000))
      if (s.kind === 'dice') for (let i = 0; i < 11; i++) expect(at(s, i * SKETCH_MS)).not.toBe(at(s, (i + 1) * SKETCH_MS))
    }
    // A coin, a hand and a die don't give the end away by how they start.
    expect(at(sketches.hand('rock').sketch!, 0)).toBe(at(sketches.hand('paper').sketch!, 0))
  })

  it('has something short to say in the eight ball', () => {
    expect(ballLines('It is certain.')).toEqual(['IT IS', 'CERTAIN'])
    expect(ballLines('Better not tell you now.')).toEqual(['BETTER NOT', 'TELL YOU', 'NOW'])
    expect(ballLines('My very best advice is a loud and clear no.')).toEqual(['NO'])
    expect(ballLines('Ask me again when the clouds have gone away.')).toEqual(['MAYBE'])
    for (const answer of defaultReplies.eightball!) expect(ballLines(answer).length, answer).toBeGreaterThan(0)
  })

  it('travels in a card, with words for a robot that can not draw it', () => {
    for (const card of cards) {
      expect(commandSchema.safeParse({ type: 'say', text: 'x', card }).success, JSON.stringify(card)).toBe(true)
      expect(sketchWords(card.sketch!)).toMatch(/^[A-Z0-9]/)
    }
    expect(sketches.number(-3)).toBeUndefined()
    expect(sketches.number(1_000_000)).toBeUndefined()
    expect(sketches.days(0, 'today')).toBeUndefined()
  })
})
