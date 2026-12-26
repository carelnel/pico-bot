// The face moves the same way in the portal's preview and on the robot. shared/life.ts (the preview)
// and firmware/life.py (the robot) are the same whole-number arithmetic written twice; here both are
// put through the same few minutes of a robot's life, step by step, and must give the same numbers:
// where each eye is, how big, how far open, where it looks. The same for the seasonal looks' floating
// bits and for the arms. The firmware side runs under MicroPython's unix port (see
// tests/firmware/README.md); without one, that half is skipped.
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { corner, expressionKeys, eyeSize, eyeTuning, faceGeometry, faceThemeKeys, poses, sized } from '../shared/face'
import type { EyeBox } from '../shared/life'
import { eyeBox, eyeMoveKeys, eyeMoves, eyeStyles, Life, lifeNumbers, shrunk, squeezed } from '../shared/life'
import { armMoves, armsAfter, armsAt, movesMs, talkBeats } from '../shared/moves'
import { reactions } from '../shared/reactions'
import { bitAt, bitSize, seasonFor, seasonOn, seasons } from '../shared/seasons'
import { chestKeys, speakingFrame } from '../shared/chest'
import { findMicropython, makeRobot } from './firmware/bench'

const micropython = findMicropython()
const GEO = { eyeY: faceGeometry.eyeY, eyeDX: faceGeometry.eyeDX, boxW: faceGeometry.eyeBox.w, boxH: faceGeometry.eyeBox.h }

type Op = [string, ...(string | number)[]]

/** A few minutes of everything that can happen to a face, the same every time. */
function lifeScript(seed: number, steps: number): Op[] {
  let s = seed
  const rnd = (n: number) => {
    s = (s * 1103515245 + 12345) % 2147483648
    return Math.floor(s / 65536) % n
  }
  const ops: Op[] = []
  let talking = 0
  for (let i = 0; i < steps; i++) {
    const r = rnd(1000)
    if (r < 25) ops.push(['pose', expressionKeys[rnd(expressionKeys.length)]!, [256, 256, 256, 512, 1024][rnd(5)]!])
    else if (r < 30) ops.push(['snap', expressionKeys[rnd(expressionKeys.length)]!])
    else if (r < 34) ops.push(['pop'])
    else if (r < 42) ops.push(['move', eyeMoveKeys[rnd(eyeMoveKeys.length)]!])
    else if (r < 47) ops.push(['look', rnd(23) - 11, rnd(15) - 7, 200 + rnd(3000)])
    else if (r < 50) ops.push(['blink', [0, 800, 2500, 4000, 30000][rnd(5)]!])
    else if (r < 53) ops.push(['around', rnd(2)])
    else if (r < 56) ops.push(['steady', rnd(2)])
    else if (r < 58) ops.push(['tune', 60 + rnd(14) * 5, rnd(21) - 10])
    else if (r < 62) talking = talking ? 0 : 20 + rnd(120)
    if (talking) {
      talking--
      ops.push(['speak', talking ? rnd(256) : -1])
    }
    if (rnd(10) === 0) ops.push(['hear', rnd(256)])
    if (rnd(40) === 0) ops.push(['sizes', 10 + rnd(40), 100 + rnd(1000), rnd(4)])
    ops.push(['step', [40, 40, 40, 40, 41, 45, 64, 64, 33, 120, 250, 7, 1, 0][rnd(14)]!])
  }
  return ops
}

const styles = faceThemeKeys.map((t) => [t, ...eyeStyles[t]] as [string, number, number, number])

/** What shared/life.ts says for a script: one row of numbers after every step. */
function runLife(seed: number, ops: Op[]): unknown[][] {
  const L = new Life(seed)
  const box: EyeBox = { cx: 0, cy: 0, ew: 0, eh: 0, cut0: 0, cut1: 0 }
  const out: unknown[][] = []
  let geo: typeof GEO & { size?: number } = GEO
  for (const op of ops) {
    const [what, a, b, c] = op as [string, never, never, never]
    if (what === 'step') {
      L.step(a)
      const row: unknown[] = [L.t, L.shownKey, L.gx, L.gy, L.ox, L.oy, L.talk, L.heard, L.frame]
      for (const e of L.eyes) row.push(e.shape, ...e.out)
      for (const [theme, wide, tall, cut] of styles) {
        const size = eyeSize[theme as keyof typeof eyeSize]
        for (const side of [-1, 1]) {
          const ring = L.eyes[side < 0 ? 0 : 1]!.shape === 'ring'
          eyeBox(L, side, geo, size.rx, size.ry, ring ? wide : 1024, ring ? tall : 1024, cut, box)
          row.push(box.cx, box.cy, box.ew, box.eh, box.cut0, box.cut1)
        }
      }
      out.push(row)
    } else if (what === 'pose') L.pose(a, b)
    else if (what === 'snap') L.snap(a)
    else if (what === 'pop') L.popIn()
    else if (what === 'speak') L.speak(a)
    else if (what === 'hear') L.hear(a)
    else if (what === 'move') L.move(a)
    else if (what === 'look') L.look(a, b, c)
    else if (what === 'blink') L.blinkMs = a
    else if (what === 'around') L.lookAround = Boolean(a)
    else if (what === 'steady') L.steady = Boolean(a)
    else if (what === 'tune') geo = { ...GEO, size: a, eyeDX: GEO.eyeDX + b }
    else if (what === 'sizes') out.push([squeezed(a, b, c), shrunk(a, b), sized(a, b)])
  }
  return out
}

const bitTimes = [0, 1, 39, 40, 999, 1000, 4095, 4096, 65537, 1234567, 268435455, ...Array.from({ length: 200 }, (_, i) => i * 173)]
const armTimes = Array.from({ length: 80 }, (_, i) => i * 37)

function firmwareSays(dir: string, script: unknown): unknown[][] {
  const file = join(dir, 'script.json')
  writeFileSync(file, JSON.stringify(script))
  const r = spawnSync(micropython!, ['-X', 'heapsize=16M', join(import.meta.dirname, 'firmware', 'lifetrace.py'), file], { cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  const line = r.stdout.split('\n').find((l) => l.startsWith('TRACE '))
  if (!line) throw new Error(`the firmware gave no trace:\n${r.stdout.slice(-2000)}\n${r.stderr.slice(-2000)}`)
  return JSON.parse(line.slice(6))
}

/** The first row where the two differ, so a failure says where to look and not "two long lists differ". */
function same(robot: unknown[][], portal: unknown[][], what: string) {
  expect(robot.length, `${what}: how many rows`).toBe(portal.length)
  for (let i = 0; i < portal.length; i++) {
    if (JSON.stringify(robot[i]) !== JSON.stringify(portal[i])) expect(robot[i], `${what}: row ${i} (the firmware's, then the portal's)`).toEqual(portal[i])
  }
}

describe('the face moves the same in the preview and on the robot', () => {
  it.skipIf(!micropython)('life.py and life.ts agree on every number, step after step', async () => {
    const dir = await makeRobot('http://127.0.0.1:1')
    for (const seed of [1, 7, 40000]) {
      const ops = lifeScript(seed * 31 + 5, 4000)
      same(firmwareSays(dir, { seed, styles, life: ops }), runLife(seed, ops), `seed ${seed}`)
    }
  }, 120_000)

  it.skipIf(!micropython)('the seasonal bits are in the same place at the same moment', async () => {
    const dir = await makeRobot('http://127.0.0.1:1')
    const at = [0, 0, 0]
    const portal = seasons.flatMap((s) => bitTimes.map((t) => s.bits.flatMap((b) => [...bitAt(b, t, at)])))
    same(firmwareSays(dir, { bits: seasons.map((s) => [s.key, bitTimes]) }), portal, 'seasonal bits')
  })

  it.skipIf(!micropython)('the arms are in the same place at the same moment', async () => {
    const dir = await makeRobot('http://127.0.0.1:1')
    const starts: [number, number][] = [[0, 0], [-22, -22], [40, 90]]
    const jobs: [string | number, [number, number], number[]][] = [...Object.keys(armMoves).flatMap((k) => starts.map((s) => [k, s, armTimes] as [string, [number, number], number[]])), ...talkBeats.map((_, i) => [i, [0, 0], armTimes] as [number, [number, number], number[]])]
    const portal = jobs.flatMap(([name, start, times]) => times.map((t) => armsAt(typeof name === 'string' ? armMoves[name as keyof typeof armMoves] : talkBeats[name]!, t, start)))
    same(firmwareSays(dir, { arms: jobs }), portal as unknown[][], 'arms')
  })
})

describe('how the face moves', () => {
  const settle = (L: Life, ms: number, dt = 40) => {
    for (let t = 0; t < ms; t += dt) L.step(dt)
  }

  it('blends between two open-eyed faces without ever closing the eyes', () => {
    const L = new Life(3)
    L.blinkMs = 0
    L.pose('angry')
    const lids: number[] = []
    for (let i = 0; i < 12; i++) {
      L.step(40)
      expect(L.eyes[0].out[5]).toBe(1024)
      lids.push(L.eyes[0].out[3]!)
    }
    // The lid comes down a little at a time and ends fully down.
    expect(lids[0]).toBeGreaterThan(0)
    expect(lids[0]).toBeLessThan(128)
    expect([...lids].sort((a, b) => a - b)).toEqual(lids)
    expect(lids.at(-1)).toBe(256)
    expect(L.blend).toBe(-1)
  })

  it('squeezes the old eye shut and opens the new one when the kind of eye changes', () => {
    const L = new Life(3)
    L.blinkMs = 0
    L.pose('happy')
    const seen: [string, number][] = []
    for (let i = 0; i < 36; i++) {
      L.step(10)
      seen.push([L.eyes[0].shape, L.eyes[0].out[5]!])
    }
    const swap = seen.findIndex(([shape]) => shape === 'happy')
    expect(swap).toBeGreaterThan(0)
    // Nearly shut just before the change, then past fully open for a moment, then exactly open.
    expect(seen[swap - 1]![1]).toBeLessThan(400)
    expect(seen[swap]![1]).toBeLessThan(300)
    expect(Math.max(...seen.map(([, o]) => o))).toBeGreaterThan(1024)
    expect(seen.at(-1)).toEqual(['happy', 1024])
    expect(L.shownKey).toBe('happy')
  })

  it('reaches every expression from every other, and ends exactly on it', () => {
    for (const from of expressionKeys) {
      for (const to of expressionKeys) {
        const L = new Life(11)
        L.snap(from)
        L.pose(to)
        settle(L, 600)
        const fresh = new Life(11)
        fresh.snap(to)
        expect(L.blend, `${from} to ${to}`).toBe(-1)
        expect(L.shownKey).toBe(to)
        expect(L.eyes.map((e) => [e.shape, e.v, e.sq])).toEqual(fresh.eyes.map((e) => [e.shape, e.v, e.sq]))
      }
    }
  })

  it('blinks about as often as asked, quickly, and sometimes twice', () => {
    const L = new Life(5)
    L.lookAround = false
    let blinks = 0
    let shut = false
    let longest = 0
    let run = 0
    const starts: number[] = []
    for (let t = 0; t < 600_000; t += 20) {
      L.step(20)
      const closed = L.eyes[0].out[5]! < 900
      if (closed && !shut) {
        blinks++
        starts.push(t)
      }
      run = closed ? run + 20 : 0
      longest = Math.max(longest, run)
      shut = closed
    }
    // Every 4 s on average, give or take the doubles: 150 in ten minutes.
    expect(blinks).toBeGreaterThan(120)
    expect(blinks).toBeLessThan(200)
    expect(longest).toBeLessThanOrEqual(lifeNumbers.blinkCloseMs + lifeNumbers.blinkShutMs + lifeNumbers.blinkOpenMs)
    const gaps = starts.slice(1).map((s, i) => s - starts[i]!)
    expect(gaps.some((g) => g < 500), 'a double blink now and then').toBe(true)
    expect(Math.min(...gaps.filter((g) => g >= 500))).toBeGreaterThanOrEqual(1900)
  })

  it('does not blink with a face that keeps its eyes shut or drawn', () => {
    for (const key of expressionKeys.filter((k) => !poses[k].blink)) {
      const L = new Life(9)
      L.snap(key)
      for (let t = 0; t < 30_000; t += 40) {
        L.step(40)
        expect(L.eyes[0].out[5], key).toBe(1024)
      }
    }
  })

  it('glances about and comes back, and keeps its eyes inside their patch of the screen', () => {
    const box: EyeBox = { cx: 0, cy: 0, ew: 0, eh: 0, cut0: 0, cut1: 0 }
    for (const theme of faceThemeKeys) {
      const L = new Life(21)
      const size = eyeSize[theme]
      let away = 0
      let home = 0
      for (let t = 0; t < 120_000; t += 40) {
        if (t % 9000 === 0) L.pose(expressionKeys[(t / 9000) % expressionKeys.length]!)
        L.step(40)
        if (Math.abs(L.gx) > 60) away++
        else home++
        for (const side of [-1, 1]) {
          const e = L.eyes[side < 0 ? 0 : 1]!
          const ring = e.shape === 'ring'
          eyeBox(L, side, GEO, size.rx, size.ry, ring ? eyeStyles[theme][0] : 1024, ring ? eyeStyles[theme][1] : 1024, eyeStyles[theme][2], box)
          if (e.shape !== 'open' && !ring) continue
          const mid = 120 + side * GEO.eyeDX
          expect(box.cx - box.ew, `${theme} ${L.shownKey}: left edge`).toBeGreaterThanOrEqual(mid - GEO.boxW / 2)
          expect(box.cx + box.ew, `${theme} ${L.shownKey}: right edge`).toBeLessThanOrEqual(mid + GEO.boxW / 2)
          expect(box.cy - box.eh, `${theme} ${L.shownKey}: top`).toBeGreaterThanOrEqual(GEO.eyeY - GEO.boxH / 2)
          expect(box.cy + box.eh, `${theme} ${L.shownKey}: bottom`).toBeLessThanOrEqual(GEO.eyeY + GEO.boxH / 2)
        }
      }
      // It looks at you most of the time, and away often enough to seem to be thinking of something.
      expect(away).toBeGreaterThan(100)
      expect(home).toBeGreaterThan(away)
    }
  })

  it('keeps eyes of any size and spacing inside their patches, and the patches on the screen and apart', () => {
    const box: EyeBox = { cx: 0, cy: 0, ew: 0, eh: 0, cut0: 0, cut1: 0 }
    const { size: sizes, spacing } = eyeTuning
    for (const by of [spacing.min, spacing.max]) {
      const half = GEO.boxW / 2
      expect(120 - (GEO.eyeDX + by) - half).toBeGreaterThanOrEqual(0)
      expect(2 * (GEO.eyeDX + by)).toBeGreaterThanOrEqual(GEO.boxW)
      for (const theme of faceThemeKeys) {
        for (const size of [sizes.min, sizes.max]) {
          const geo = { ...GEO, eyeDX: GEO.eyeDX + by, size }
          const L = new Life(5)
          for (let t = 0; t < 40_000; t += 40) {
            if (t % 2000 === 0) L.pose(expressionKeys[(t / 2000) % expressionKeys.length]!)
            L.step(40)
            for (const side of [-1, 1]) {
              const e = L.eyes[side < 0 ? 0 : 1]!
              const ring = e.shape === 'ring'
              eyeBox(L, side, geo, eyeSize[theme].rx, eyeSize[theme].ry, ring ? eyeStyles[theme][0] : 1024, ring ? eyeStyles[theme][1] : 1024, eyeStyles[theme][2], box)
              const w = ring || e.shape === 'open' ? box.ew : sized(32, size)
              expect(Math.abs(box.cx - 120 - side * geo.eyeDX) + w, `${theme} ${L.shownKey} at ${size}%`).toBeLessThanOrEqual(half)
              if (ring || e.shape === 'open') expect(Math.abs(box.cy - geo.eyeY) + box.eh, `${theme} ${L.shownKey} at ${size}%`).toBeLessThanOrEqual(GEO.boxH / 2)
            }
          }
        }
      }
    }
  })

  it('rounds corners from square through a pill to an oval', () => {
    expect(corner(26, 41, 0)).toEqual([0, 0])
    expect(corner(26, 41, 75)).toEqual([26, 26])
    expect(corner(26, 41, 100)).toEqual([26, 41])
    expect(corner(36, 13, 100)).toEqual([36, 13])
    let last = 0
    for (let r = 0; r <= 100; r += 5) {
      const [x, y] = corner(26, 41, r)
      expect(x + y).toBeGreaterThanOrEqual(last)
      last = x + y
    }
  })

  it('holds still when looking around is switched off', () => {
    const L = new Life(2)
    L.lookAround = false
    for (let t = 0; t < 60_000; t += 40) {
      L.step(40)
      expect([L.gx, L.gy]).toEqual([0, 0])
    }
  })

  it('moves at the same pace whether it is drawn 60 times a second or 8', () => {
    const run = (dt: number) => {
      const L = new Life(4)
      L.blinkMs = 0
      L.lookAround = false
      L.pose('sad')
      const at: Record<number, number> = {}
      for (let t = dt; t <= 480; t += dt) {
        L.step(dt)
        at[t] = L.eyes[0].out[4]!
      }
      return at
    }
    const fast = run(16)
    const slow = run(120)
    // Halfway through the blend both are about halfway; at the end both are exactly there.
    expect(Math.abs(fast[112]! - slow[120]!)).toBeLessThan(40)
    expect(fast[480]).toBe(256)
    expect(slow[480]).toBe(256)
  })

  it('opens its mouth as far as the voice is loud, and shuts it when the voice stops', () => {
    const L = new Life(6)
    expect(L.talk).toBe(-1)
    L.speak(0)
    L.step(40)
    expect(L.talk).toBe(0)
    const tops: number[] = []
    for (const loud of [10, 40, 80, 130, 255]) {
      L.speak(loud)
      L.step(40)
      tops.push(L.talk)
    }
    expect(tops).toEqual([0, 1, 2, 3, 4])
    // No more sound: the mouth closes within a fifth of a second, not at once.
    L.step(40)
    expect(L.talk).toBeGreaterThan(0)
    settle(L, 240)
    expect(L.talk).toBe(0)
    L.speak(-1)
    expect(L.talk).toBe(-1)
  })

  it('has a made-up voice with words and gaps for when there is none to hear', () => {
    const v = lifeNumbers.pretend
    expect(v.filter((x) => x === 0).length).toBeGreaterThan(4)
    expect(v.filter((x) => x >= lifeNumbers.talkSteps[3]!).length).toBeGreaterThan(4)
  })

  it('nods, shakes and rolls its eyes, and ends looking straight ahead', () => {
    for (const name of eyeMoveKeys) {
      const L = new Life(8)
      L.blinkMs = 0
      L.lookAround = false
      L.move(name)
      let far = 0
      const ms = eyeMoves[name].at(-1)![0]
      for (let t = 0; t < ms + 600; t += 20) {
        L.step(20)
        far = Math.max(far, Math.abs(L.gx), Math.abs(L.gy))
        expect(Math.abs(L.gx), name).toBeLessThanOrEqual(11 * 16)
        expect(Math.abs(L.gy), name).toBeLessThanOrEqual(7 * 16)
      }
      expect(far, name).toBeGreaterThan(80)
      expect([L.gx, L.gy], name).toEqual([0, 0])
    }
  })
})

describe('arms, reactions and seasonal looks', () => {
  it('every gesture has steps, starts from wherever the arms are and ends where its last step says', () => {
    for (const [name, steps] of Object.entries(armMoves)) {
      expect(steps.length, name).toBeGreaterThan(0)
      expect(armsAt(steps, 0, [30, 60]), name).toEqual([30, 60])
      expect(armsAt(steps, movesMs(steps), [30, 60]), name).toBeNull()
      for (const [l, r, ms] of steps) {
        expect(ms).toBeGreaterThanOrEqual(100)
        for (const v of [l, r]) if (v !== null) expect(v >= -30 && v <= 150, `${name}: ${v}`).toBe(true)
      }
      // All but the droop (which stays down until something else moves it) bring the arms back to rest.
      if (name !== 'droop') expect(armsAfter(steps, [0, 0]), name).toEqual([0, 0])
    }
  })

  it('keeps the arm movements while talking small and slow', () => {
    for (const steps of talkBeats) {
      expect(Math.max(...steps.flatMap(([l, r]) => [l ?? 0, r ?? 0]))).toBeLessThanOrEqual(25)
      expect(Math.min(...steps.map((s) => s[2]))).toBeGreaterThanOrEqual(200)
    }
  })

  it('every reaction uses faces, chest drawings, gestures and eye moves that exist, in order, within its time', () => {
    for (const r of reactions) {
      let last = -1
      for (const s of r.steps as readonly { at: number; face?: string; chest?: string; gesture?: string; eyes?: string }[]) {
        expect(s.at, r.key).toBeGreaterThan(last)
        expect(s.at, r.key).toBeLessThan(r.ms)
        last = s.at
        if (s.face) expect(expressionKeys, r.key).toContain(s.face)
        if (s.chest) expect(chestKeys, r.key).toContain(s.chest)
        if (s.gesture) expect(Object.keys(armMoves), r.key).toContain(s.gesture)
        if (s.eyes) expect(eyeMoveKeys, r.key).toContain(s.eyes)
      }
    }
  })

  it('wears each seasonal look on its days and none on an ordinary one', () => {
    expect(seasonOn(12, 24)).toBe('christmas')
    expect(seasonOn(12, 27)).toBeNull()
    expect(seasonOn(12, 31)).toBe('newyear')
    expect(seasonOn(1, 1)).toBe('newyear')
    expect(seasonOn(1, 2)).toBeNull()
    expect(seasonOn(2, 14)).toBe('valentine')
    expect(seasonOn(10, 31)).toBe('halloween')
    expect(seasonOn(6, 15)).toBeNull()
    expect(seasonOn(6, 15, 'birthday_owner')).toBe('party')
    expect(seasonFor('off', 12, 24)).toBeNull()
    expect(seasonFor('auto', 12, 24)).toBe('christmas')
    expect(seasonFor('halloween', 6, 15)).toBe('halloween')
    expect(seasonFor('no-such-look', 6, 15)).toBeNull()
  })

  it('keeps every seasonal bit on the screen, whole, at every moment', () => {
    const at = [0, 0, 0]
    for (const s of seasons) {
      expect(s.bits.length, s.key).toBeGreaterThan(0)
      expect(s.bits.length, `${s.key}: few enough to stay cheap to draw`).toBeLessThanOrEqual(16)
      for (const b of s.bits) {
        const [w, h] = bitSize(b)
        for (const f of b.frames) expect(f.every((row) => row.length === b.frames[0]![0]!.length) && f.length === b.frames[0]!.length, `${s.key}: pictures of one size`).toBe(true)
        for (const t of bitTimes) {
          bitAt(b, t, at)
          expect(at[0]! >= 0 && at[0]! + w <= 240 && at[1]! >= 0 && at[1]! + h <= 240, `${s.key} at ${t}: ${at}`).toBe(true)
          expect(at[2]! >= 0 && at[2]! < b.frames.length).toBe(true)
        }
      }
    }
  })

  it('makes the speaking bars as tall as the voice is loud', () => {
    const lit = (frame: string[]) => frame.join('').split('#').length - 1
    const at = (level: number) => lit(speakingFrame(level, 0))
    expect(at(0)).toBeGreaterThan(0)
    expect(at(0)).toBeLessThan(at(2))
    expect(at(2)).toBeLessThan(at(4))
    // At full voice it is the drawing the chest always showed for "speaking".
    expect(speakingFrame(4, 0)).toEqual(['...##...', '..####..', '.######.', '########', '########', '.######.', '..####..', '...##...'])
  })
})
