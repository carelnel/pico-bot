// What runs for a while goes on the robot's face, however it was started, and off it when it is over.
import { freshData, secretOf } from './setup'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pauseFocus, startFocus, stopFocus, tickFocus } from '../../server/utils/day'
import { addReminder, cancelReminder, takeDue } from '../../server/utils/reminders'
import { respond } from '../../server/utils/respond'
import { announce, getRobot, pair, takeCommands, touchRobot } from '../../server/utils/robots'
import { updateSection } from '../../server/utils/settings'
import { deliverTicker, tickTickers } from '../../server/utils/ticker'

;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

const [ID, OLD] = ['pb-new', 'pb-old']
interface Sent { type: string; on: boolean; kind?: string; label?: string; total?: number; began?: number; at?: number; seconds?: number; paused?: boolean; from?: number; down?: boolean }
const start = Date.now()
/** Moves the clock on, looks at what runs, and hands over what the robot is told about it. */
const look = (seconds = 0, id = ID): Sent[] => {
  vi.setSystemTime(Date.now() + seconds * 1000)
  for (const r of [ID, OLD]) touchRobot(r, { mode: 'idle' }, undefined)
  tickTickers()
  return takeCommands(id).filter((c) => c.type === 'ticker').map((c) => c.payload as Sent)
}
const say = (text: string, id = ID) => respond(id, text)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: start })
  freshData()
  updateSection('quirks', { enabled: false })
  pair(ID, announce({ id: ID, secret: secretOf(1), firmware: 'sim', capabilities: { audio: 'i2s', ticker: 1 } }, undefined).code!)
  pair(OLD, announce({ id: OLD, secret: secretOf(2), firmware: 'sim', capabilities: { audio: 'i2s' } }, undefined).code!)
  look()
})
afterEach(async () => {
  await stopFocus(ID)
  look()
  vi.useRealTimers()
})

describe('what runs for a while, on its face', () => {
  it('shows the stopwatch until it is stopped, and then the time it took', async () => {
    await say('start the stopwatch')
    expect(look(1)).toEqual([expect.objectContaining({ on: true, kind: 'stopwatch' })])
    expect(look(60)).toEqual([])
    // Asked for: on its face again, should a tap have taken it off.
    expect((await say('how long has it been')).card).toBeUndefined()
    expect(look()).toHaveLength(1)
    expect((await say('stop the stopwatch')).card).toMatchObject({ title: 'STOPWATCH', lines: ['1:01'] })
    expect(look()).toEqual([expect.objectContaining({ on: false })])
    expect(look(5)).toEqual([])
  })

  it('says how long it has been running at the moment the robot is handed it', async () => {
    await say('start the stopwatch')
    const [c] = look()
    vi.setSystemTime(Date.now() + 2500)
    expect(deliverTicker(ID, c as never)).toMatchObject({ kind: 'stopwatch', at: 2500 })
    expect(deliverTicker(ID, c as never)).not.toHaveProperty('began')
    touchRobot(ID, { mode: 'idle', expression: 'ticker' }, undefined)
    expect(getRobot(ID).ticker).toMatchObject({ card: { kind: 'stopwatch' } })
  })

  it('shows the timer that ends first, then the next, and takes the last one off', async () => {
    await say('set a pasta timer for ten minutes')
    expect(look()).toEqual([expect.objectContaining({ kind: 'timer', label: 'PASTA', total: 600 })])
    const eggs = addReminder({ robotId: ID, kind: 'timer', text: 'eggs', seconds: 180, dueAt: new Date(Date.now() + 180_000), source: 'portal' })
    expect(look()).toEqual([expect.objectContaining({ label: 'EGGS +1', total: 180 })])
    cancelReminder(eggs.id)
    const [back] = look(30)
    expect(back).toMatchObject({ label: 'PASTA' })
    expect(deliverTicker(ID, back as never)).toMatchObject({ at: 30_000 })
    vi.setSystemTime(Date.now() + 600_000)
    takeDue()
    expect(look()).toEqual([expect.objectContaining({ on: false })])
  })

  it('shows the one you ask about when several things run', async () => {
    await say('set a timer for ten minutes')
    look(5)
    await say('start the stopwatch')
    expect(look()).toEqual([expect.objectContaining({ kind: 'stopwatch' })])
    vi.setSystemTime(Date.now() + 5000)
    await say('how long is left on the timer')
    expect(look()).toEqual([expect.objectContaining({ kind: 'timer' })])
  })

  it('follows a focus session through a pause and its break', async () => {
    await startFocus(ID, 600, 2)
    expect(look()).toEqual([expect.objectContaining({ kind: 'focus', label: 'ROUND 1/2', total: 600 })])
    vi.setSystemTime(Date.now() + 60_000)
    await pauseFocus(ID)
    expect(look()).toEqual([expect.objectContaining({ paused: true, at: 60_000 })])
    expect(look(30)).toEqual([])
    await stopFocus(ID)
    await startFocus(ID, 60, 2)
    look()
    vi.setSystemTime(Date.now() + 61_000)
    await tickFocus()
    expect(look()).toEqual([expect.objectContaining({ kind: 'break', label: 'BREAK', total: 300 })])
  })

  it('counts and breathes along on its face too', async () => {
    await say('count down from five')
    vi.advanceTimersByTime(30_000)
    expect(takeCommands(ID).map((c) => c.payload).find((c) => c.type === 'ticker')).toMatchObject({ kind: 'count', from: 5, down: true, total: 6 })
    await say('breathe with me')
    vi.advanceTimersByTime(30_000)
    const sent = takeCommands(ID).map((c) => c.payload)
    expect(sent.find((c) => c.type === 'ticker')).toMatchObject({ kind: 'breathe', total: 56 })
    // (A sleepy face would lie over it.)
    expect(sent.some((c) => c.type === 'expression' && c.name === 'sleepy')).toBe(false)
  })

  it('keeps to the setting, and to robots that know how', async () => {
    await say('start the stopwatch', OLD)
    await say('breathe with me', OLD)
    vi.advanceTimersByTime(30_000)
    const old = takeCommands(OLD).map((c) => c.payload)
    expect(old.some((c) => c.type === 'ticker')).toBe(false)
    expect(old.some((c) => c.type === 'expression' && c.name === 'sleepy')).toBe(true)
    updateSection('face', { ticker: 'moment' }, ID)
    await say('start the stopwatch')
    expect(look()).toEqual([expect.objectContaining({ kind: 'stopwatch', seconds: 15 })])
    updateSection('face', { ticker: 'off' }, ID)
    expect(look()).toEqual([expect.objectContaining({ on: false })])
    expect((await say('stop the stopwatch')).card).toBeUndefined()
  })

  it('is told again after it was away', async () => {
    await say('start the stopwatch')
    look()
    vi.setSystemTime(Date.now() + 3600_000)
    tickTickers()
    expect(look()).toEqual([expect.objectContaining({ kind: 'stopwatch' })])
  })

  it('still answers praise and love in its own way', async () => {
    const talk = (await say('let\'s talk')).say
    expect((await say('good robot')).say).not.toBe(talk)
    expect((await say('I love you')).command).toBe('love')
  })
})
