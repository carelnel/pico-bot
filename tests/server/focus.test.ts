import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it } from 'vitest'
import { focusFor, startFocus, stopFocus } from '../../server/utils/day'
import { announce, pair } from '../../server/utils/robots'
import { getSettings, updateSection } from '../../server/utils/settings'

beforeEach(() => {
  freshData()
  for (const [id, n] of [['pb-one', 1], ['pb-two', 2]] as const) pair(id, announce({ id, secret: secretOf(n) }, undefined).code!)
})

describe('focus sessions with more than one robot', () => {
  it('puts do not disturb on, and back to what it was afterwards', async () => {
    updateSection('sound', { mode: 'soft' })
    await startFocus('pb-one', 600)
    expect(getSettings().sound.mode).toBe('dnd')
    expect(focusFor('pb-one')?.phase).toBe('focus')
    await stopFocus('pb-one')
    expect(getSettings().sound.mode).toBe('soft')
    expect(focusFor('pb-one')).toBeNull()
  })

  it('keeps do not disturb on until the last robot\'s session ends, then restores the first setting', async () => {
    updateSection('sound', { mode: 'soft' })
    await startFocus('pb-one', 600)
    await startFocus('pb-two', 1200)
    await stopFocus('pb-one')
    // The other one is still at it.
    expect(getSettings().sound.mode).toBe('dnd')
    expect(Date.parse(getSettings().sound.modeUntil)).toBeGreaterThan(Date.now() + 1100_000)
    await stopFocus('pb-two')
    expect(getSettings().sound.mode).toBe('soft')
  })
})
