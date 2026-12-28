import { describe, expect, it } from 'vitest'
import { board } from '../shared/boards'
import type { FoundParts } from '../shared/connected'
import { partAbout, partKeys, partsOff, partWires, standing, summary, switches } from '../shared/connected'

const found = (parts: FoundParts['parts'], seen: FoundParts['seen'] = {}): FoundParts => ({ at: '', parts, pins: {}, seen })

describe('which parts are connected', () => {
  it('lists the wires of a part on the pins the robot has them on', () => {
    const b = board('firebeetle2_s3')
    expect(partWires('speaker', b, {}, { amp_bclk: 9, amp_lrc: 4, amp_din: 6 }).wires).toEqual([{ from: 'BCLK', to: 'D7 · IO9' }, { from: 'LRC', to: 'A0 · IO4' }, { from: 'DIN', to: 'A2 · IO6' }])
    expect(partWires('chest', b, { matrix: 'ws2812' }, b.pins).wires).toHaveLength(1)
    expect(partWires('buttons', b, {}, { btn_left: 43 }).wires).toEqual([{ from: 'Left', to: 'TX · IO43' }])
    for (const s of switches) for (const o of s.on) for (const p of s.parts) expect(partWires(p, b, { [s.key]: o.value }, b.pins).wires.length, p).toBeGreaterThan(0)
  })

  it('counts in what somebody saw, only for a part that can\'t answer', () => {
    const chest = { part: 'chest', state: 'ask', detail: '' } as const
    expect(standing(chest)).toBe('ask')
    expect(standing(chest, { works: true })).toBe('found')
    expect(standing({ ...chest, state: 'fault' }, { works: true })).toBe('fault')
    const speaker = { part: 'speaker', state: 'missing', detail: '' } as const
    expect(summary(found([chest, speaker]))).toEqual({ tone: 'warn', text: 'Needs a look: amplifier and speaker. For you to check: chest lights.' })
    expect(summary(found([chest], { chest: { works: true, at: '' } })).text).toMatch(/^Everything/)
  })

  it('knows what a robot was made without', () => {
    expect(partsOff({ matrix: 'none', audio: false, servos: true, touch: 'none', presence: false, knob: true, buttons: false })).toEqual(['chest', 'mic', 'speaker', 'sensor', 'touch', 'buttons'])
    expect(partsOff({})).toEqual([])
    // Whoever has to look or listen is told at what.
    for (const p of partKeys) if (p !== 'mic') expect(partAbout[p].question, p).toMatch(/\?$/)
  })
})
