import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { acknowledge, alert, isRinging } from '../../server/utils/notify'
import { announce, pair, touchRobot } from '../../server/utils/robots'

// No speech service in tests: the alert is still queued, without a voice.
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

beforeEach(() => {
  freshData()
  for (const [id, n] of [['pb-one', 1], ['pb-two', 2], ['pb-three', 3]] as const) {
    pair(id, announce({ id, secret: secretOf(n) }, undefined).code!)
    touchRobot(id, { mode: 'idle' }, undefined)
  }
})

describe('an alarm that keeps ringing', () => {
  it('stops on every robot it rings on when one of them is tapped', async () => {
    for (const robotId of ['pb-one', 'pb-two']) await alert({ kind: 'alarm', text: 'Wake up', robotId, ring: true, group: 'alarm-7' })
    await alert({ kind: 'timer', text: 'Pasta', robotId: 'pb-three', ring: true })
    expect(['pb-one', 'pb-two', 'pb-three'].map(isRinging)).toEqual([true, true, true])
    expect(acknowledge('pb-two')).toBe(true)
    // The alarm is over everywhere; somebody else's pasta timer is not.
    expect(['pb-one', 'pb-two', 'pb-three'].map(isRinging)).toEqual([false, false, true])
    expect(acknowledge('pb-two')).toBe(false)
  })
})
