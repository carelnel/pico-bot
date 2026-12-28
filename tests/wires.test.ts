import { describe, expect, it } from 'vitest'
import { pinDefs } from '../shared/boards'
import { inkOn, needsEdge, readLook, usualColor, wireColors, wireName } from '../shared/wires'

describe('the wires in the wiring picture', () => {
  it('have a name and a usual colour each', () => {
    expect(wireName('amp_din')).toBe('Amp DIN')
    expect(wireName('servo_left')).toBe('Servo L arm')
    for (const p of pinDefs) expect(usualColor(p.key)).toMatch(/^#[0-9a-f]{6}$/)
    expect(new Set(pinDefs.filter((p) => p.key !== 'np_pin').map((p) => wireName(p.key))).size).toBe(pinDefs.length - 1)
  })

  it('can be read in every colour', () => {
    const ink = Object.fromEntries(wireColors.map((c) => [c.name, inkOn(c.color)]))
    expect(ink).toMatchObject({ Black: '#ffffff', Blue: '#ffffff', White: '#0b0f17', Yellow: '#0b0f17' })
    expect(needsEdge('#1f1f23')).toBe(true)
    expect(needsEdge('#facc15')).toBe(false)
  })

  it('come back as they were kept, without anything odd', () => {
    expect(readLook({ turn: 180, colors: { amp_din: '#2563EB' } })).toEqual({ turn: 180, colors: { amp_din: '#2563eb' } })
    expect(readLook({ turn: 45, colors: { amp_din: 'url(x)', nonsense: '#ffffff', mic_sd: 3 } })).toEqual({ turn: 0, colors: {} })
    for (const junk of [null, 'x', 3, [], { colors: 'red' }]) expect(readLook(junk)).toEqual({ turn: 0, colors: {} })
  })
})
