// What the moving face costs the robot. The firmware's own face.py, life.py, decor.py and chest.py
// run under MicroPython's unix port (tests/firmware/cost.py) through a few scenes at 25 ticks a
// second, counting what a real board would have to do each tick: bytes clocked out to the screen,
// rows sent to the chest, memory used up. The limits here are a fence, set a little above what was
// measured when the face learned to move (docs/face-life.md has the table), so a change that makes
// the face heavier fails here and not as a stutter on somebody's desk.
//
// What this cannot measure is the time the board's own processor takes over the Python; for that
// there is `checkup.pace()` on the robot. Skipped without a `micropython` binary.
import { describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { faceGeometry as g, faceThemeKeys } from '../shared/face'
import { findMicropython, makeRobot } from './firmware/bench'

const micropython = findMicropython()

interface Scene { scene: string; ticks: number; bytes: number; worstBytes: number; quietPct: number; patches: number; chestRows: number; garbage: number; worstGarbage: number }
interface Cost { theme: string; baud: number; scenes: Scene[]; faceBytes: number; dressedBytes: number; errors: string[] }

async function cost(dir: string, theme: string): Promise<Cost> {
  // Not spawnSync: the five faces are measured side by side.
  const r = await promisify(execFile)(micropython!, ['-X', 'heapsize=16M', join(import.meta.dirname, 'firmware', 'cost.py'), theme], { cwd: dir, encoding: 'utf8' })
  const line = r.stdout.split('\n').find((l) => l.startsWith('COST '))
  if (!line) throw new Error(`no measurement:\n${r.stdout.slice(-2000)}\n${r.stderr.slice(-2000)}`)
  return JSON.parse(line.slice(5))
}

/** Milliseconds the screen's wire is busy with this many bytes. */
const wireMs = (bytes: number, baud: number) => (bytes * 8000) / baud

describe.skipIf(!micropython).concurrent('what the moving face costs the robot', () => {
  it.each(faceThemeKeys)('stays within its budget with the %s face', async (theme) => {
    const c = await cost(await makeRobot('http://127.0.0.1:1'), theme)
    expect(c.errors).toEqual([])
    const scene = (name: string) => c.scenes.find((s) => s.scene === name)!
    // The whole face in one tick is the most there is to send: both eyes, the mouth and the corner.
    const whole = 2 * (g.eyeBox.w * g.eyeBox.h * 2) + 112 * 36 * 2 + 60 * 38 * 2
    for (const s of c.scenes) {
      // No tick sends much more than the whole face once (a seasonal look adds its loose bits).
      expect(s.worstBytes, `${s.scene}: most in one tick`).toBeLessThanOrEqual(whole + 6000)
      // The wire is never busy for more than about a third of a 40 ms tick.
      expect(wireMs(s.worstBytes, c.baud), `${s.scene}: wire time`).toBeLessThan(14)
    }
    // At rest it mostly leaves the screen alone: only a blink, a glance or a breath redraws an eye.
    expect(scene('resting').bytes).toBeLessThan(9000)
    expect(scene('resting').quietPct).toBeGreaterThan(65)
    expect(scene('resting').garbage).toBeLessThan(700)
    // Talking: the mouth follows the voice, the eyes go on as before; the chest gets only the rows that changed.
    expect(scene('talking').bytes).toBeLessThan(12500)
    expect(scene('talking').garbage).toBeLessThan(1500)
    expect(scene('talking').chestRows).toBeLessThan(450)
    expect(scene('changing face every 0.8 s').bytes).toBeLessThan(19000)
    expect(scene('changing face every 0.8 s').garbage).toBeLessThan(2200)
    // The seasonal looks are the dearest thing it does; confetti most of all.
    for (const s of c.scenes.filter((x) => x.scene.includes('wearing'))) {
      expect(s.bytes, s.scene).toBeLessThan(44000)
      expect(s.garbage, s.scene).toBeLessThan(10000)
    }
    // What it keeps hold of: the scratch picture for a part and its numbers; a look adds its little pictures.
    expect(c.faceBytes).toBeLessThan(40000)
    expect(c.dressedBytes).toBeLessThan(64000)
  }, 180_000)
})
