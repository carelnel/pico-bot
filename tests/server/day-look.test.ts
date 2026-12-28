// The look somebody chose is the look the robot wears, whatever day it is, unless it was told that
// the day may change it. Then the portal knows what was changed, and one switch takes all of it away.
import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDb } from '../../server/utils/db'
import { restingLook, tickQuirks, wornToday } from '../../server/utils/quirks'
import { replyToRobot } from '../../server/utils/respond'
import { saveLook } from '../../server/utils/looks'
import { announce, getRobot, pair, touchRobot } from '../../server/utils/robots'
import { robotConfig, settingsFor, updateSection } from '../../server/utils/settings'

vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

const id = 'pb-one'
/** What the robot is told to look like at rest, as the heartbeat does it. */
function told() {
  const c = robotConfig(settingsFor(id), { ...restingLook(getRobot(id)) })
  return { theme: c.face.theme, expression: c.face.idleExpression, chest: c.chest.idleAnimation, season: c.face.season }
}
const chosen = { theme: 'soft', expression: 'neutral', chest: 'heartbeat', season: '' }
const at = (when: string) => vi.setSystemTime(new Date(when))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  at('2027-05-18T14:20:00Z')
  freshData()
  pair(id, announce({ id, secret: secretOf(1), firmware: '0.20.0', capabilities: { life: 1 } }, undefined).code!)
  touchRobot(id, { mode: 'idle' }, undefined)
  updateSection('ai', { provider: 'none' })
  updateSection('clock', { timeZone: 'UTC' })
  updateSection('face', { theme: 'soft', idleExpression: 'neutral' }, id)
  updateSection('quirks', { ownerBirthday: '05-18' })
})

describe('the look that was chosen', () => {
  it('stays on a birthday, at night, at Christmas and in a bad mood', async () => {
    expect(told()).toEqual(chosen)
    for (const when of ['2027-05-18T23:30:00Z', '2027-05-19T07:00:00Z', '2027-12-25T12:00:00Z', '2027-10-31T12:00:00Z', '2027-02-14T12:00:00Z']) {
      at(when)
      expect(told(), when).toEqual(chosen)
      expect(wornToday(getRobot(id))).toBeNull()
    }
    await replyToRobot(id, 'you are useless')
    expect(told()).toEqual(chosen)
  })

  it('is not interrupted by cakes and party faces either', async () => {
    updateSection('quirks', { liveliness: 100, chattiness: 0 })
    const shown = async () => {
      for (let i = 0; i < 150; i++) {
        vi.setSystemTime(Date.now() + 60_000)
        touchRobot(id, { mode: 'idle' }, undefined)
        await tickQuirks()
      }
      return (useDb().prepare("SELECT payload FROM commands WHERE type != 'say'").all() as { payload: string }[]).map((c) => c.payload).join()
    }
    expect(await shown()).not.toMatch(/cake|excited|"cheer"/)
    updateSection('face', { followsDay: true }, id)
    expect(await shown()).toMatch(/cake/)
  })

  it('keeps a seasonal look somebody picked for good', () => {
    updateSection('face', { seasonal: 'christmas' }, id)
    expect(told().season).toBe('christmas')
  })
})

describe('when the day may change its look', () => {
  beforeEach(() => void updateSection('face', { followsDay: true }, id))

  it('dresses up, and the portal knows in what and why', () => {
    expect(told()).toEqual({ theme: 'anime', expression: 'excited', chest: 'cake', season: 'party' })
    expect(wornToday(getRobot(id))).toEqual({ theme: 'anime', expression: 'excited', chest: 'cake', season: 'party', why: 'it\'s your birthday' })
  })

  it('says exactly what the robot was told, whichever habits are on', () => {
    for (const on of [{ dressUp: false }, { moodFace: false, dressUp: true }, { dayChest: false, moodFace: true }, { dressUp: false, moodFace: false, dayChest: false }]) {
      updateSection('quirks', { on }, id)
      const worn = wornToday(getRobot(id))
      expect({ theme: worn?.theme ?? chosen.theme, expression: worn?.expression ?? chosen.expression, chest: worn?.chest ?? chosen.chest, season: worn?.season ?? '' }, JSON.stringify(on)).toEqual(told())
    }
  })

  it('has its own look back at once when that is switched off', () => {
    expect(told().chest).toBe('cake')
    updateSection('face', { followsDay: false }, id)
    expect(told()).toEqual(chosen)
  })

  it.each(['use your normal eyes', 'stop dressing up', 'go back to your default face'])('and when told "%s"', async (words) => {
    await replyToRobot(id, words)
    expect(settingsFor(id).face.followsDay).toBe(false)
    expect(told()).toEqual(chosen)
  })

  it('puts on a saved look that is called Normal when that is asked for', async () => {
    saveLook(id, 'Normal')
    updateSection('face', { theme: 'pixel' }, id)
    await replyToRobot(id, 'use your normal look')
    expect(told()).toEqual(chosen)
  })
})
