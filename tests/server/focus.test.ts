import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it } from 'vitest'
import { focusFor, startFocus, stopFocus } from '../../server/utils/day'
import { announce, pair } from '../../server/utils/robots'
import { settingsFor, updateSection } from '../../server/utils/settings'

beforeEach(() => {
  freshData()
  for (const [id, n] of [['pb-one', 1], ['pb-two', 2]] as const) pair(id, announce({ id, secret: secretOf(n) }, undefined).code!)
})

const mode = (robotId: string) => settingsFor(robotId).sound.mode

describe('focus sessions with more than one robot', () => {
  it('puts do not disturb on, and back to what it was afterwards', async () => {
    updateSection('sound', { mode: 'soft' })
    await startFocus('pb-one', 600)
    expect(mode('pb-one')).toBe('dnd')
    expect(focusFor('pb-one')?.phase).toBe('focus')
    await stopFocus('pb-one')
    expect(mode('pb-one')).toBe('soft')
    expect(focusFor('pb-one')).toBeNull()
  })

  it('keeps only its own robot quiet, and ends one without ending the other', async () => {
    updateSection('sound', { mode: 'soft' })
    await startFocus('pb-one', 600)
    expect(mode('pb-two')).toBe('soft')
    await startFocus('pb-two', 1200)
    await stopFocus('pb-one')
    expect(mode('pb-one')).toBe('soft')
    // The other one is still at it.
    expect(mode('pb-two')).toBe('dnd')
    await stopFocus('pb-two')
    expect(mode('pb-two')).toBe('soft')
  })
})
