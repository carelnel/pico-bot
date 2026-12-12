import { describe, expect, it } from 'vitest'
import { boards } from '../shared/boards'
import { chestAnimations, frameBytes } from '../shared/chest'
import { expressionKeys } from '../shared/face'
import { commandSchema, heartbeatSchema } from '../shared/protocol'

describe('chest animations', () => {
  it('every frame is 8 rows of 8 dots', () => {
    for (const a of chestAnimations) {
      expect(a.frames.length, a.key).toBeGreaterThan(0)
      for (const f of a.frames) {
        expect(f, a.key).toHaveLength(8)
        for (const row of f) expect(row, a.key).toHaveLength(8)
      }
    }
  })

  it('has the animations from the design', () => {
    const keys = chestAnimations.map((a) => a.key)
    for (const k of ['heartbeat', 'listening', 'speaking', 'thinking', 'notification', 'wifi', 'sleeping', 'warning', 'happy']) expect(keys).toContain(k)
  })

  it('packs a frame into one byte per row, leftmost dot first', () => {
    const frame = ['#.......', '.......#', '########', '........', '........', '........', '........', '........']
    expect(frameBytes(frame).slice(0, 3)).toEqual([0x80, 0x01, 0xff])
  })
})

describe('faces', () => {
  it('has the expressions from the design', () => {
    for (const k of ['neutral', 'happy', 'sad', 'angry', 'surprised', 'sleepy', 'thinking', 'listening']) expect(expressionKeys).toContain(k)
  })
})

describe('protocol', () => {
  it('accepts a first heartbeat without a config version', () => {
    const r = heartbeatSchema.safeParse({ state: { expression: 'neutral' }, configVersion: null, done: [], events: [] })
    expect(r.success).toBe(true)
  })

  it('rejects unknown commands', () => {
    expect(commandSchema.safeParse({ type: 'explode' }).success).toBe(false)
    expect(commandSchema.safeParse({ type: 'expression', name: 'happy' }).success).toBe(true)
  })
})

describe('boards', () => {
  it('never puts two parts on one pin', () => {
    for (const b of boards) {
      const used = Object.entries(b.pins).filter(([, v]) => v >= 0)
      const pins = used.map(([, v]) => v)
      expect(new Set(pins).size, b.key).toBe(pins.length)
    }
  })
})
