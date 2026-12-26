import { freshData, secretOf } from './setup'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OwnCommand } from '../../shared/settings'
import { nextAt, tickRoutines } from '../../server/utils/routines'
import { pendingReminders } from '../../server/utils/reminders'
import { previewReply, replyToRobot } from '../../server/utils/respond'
import { announce, commandHistory, pair, touchRobot } from '../../server/utils/robots'
import { settingsFor, updateSection } from '../../server/utils/settings'

const calls: { url: string; method: string; body?: string }[] = []
let broken: string[] = []
vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
  const to = String(url)
  if (!to.startsWith('http://home.test')) throw new Error('offline')
  calls.push({ url: to, method: init?.method ?? 'GET', body: init?.body as string | undefined })
  if (broken.some((b) => to.includes(b))) return new Response('no', { status: 500 })
  return new Response(JSON.stringify({ message: '21 degrees' }), { headers: { 'content-type': 'application/json' } })
}))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => readdirSync('personalities'), getItem: async (key: string) => readFileSync(join('personalities', key), 'utf8') })

const base: OwnCommand = { id: 'night', phrases: ['good night'], reply: 'Good night.', expression: 'sleepy', chest: 'moon', gesture: 'none', url: '', method: 'GET', body: '', failed: '', steps: [], at: '', days: [], robot: '' }
const teach = (...list: Partial<OwnCommand>[]) => updateSection('own', { commands: list.map((c) => ({ ...base, ...c })) })
const robot = (id: string, n: number) => {
  pair(id, announce({ id, secret: secretOf(n) }, undefined).code!)
  touchRobot(id, { mode: 'idle' }, undefined)
}
const saysOf = (id: string) => commandHistory(id, 50, undefined, true).filter((c) => c.type === 'say').map((c) => (c.payload as { text: string }).text)

beforeEach(() => {
  freshData()
  calls.length = 0
  broken = []
  robot('pb-one', 1)
  updateSection('ai', { provider: 'none' })
  // The time doesn't matter to these tests, so its quiet nights are out of the way.
  updateSection('sound', { nightEnabled: false } as never)
})
afterEach(() => vi.useRealTimers())

describe('one phrase that does several things', () => {
  it('dims it, sets the alarm, calls the lights and sends it to sleep', async () => {
    teach({ steps: [{ do: 'dim', level: 15 }, { do: 'alarm', at: '07:00', workdays: false }, { do: 'call', method: 'POST', url: 'http://home.test/lights', body: '{"on":false}' }, { do: 'sleep' }] })
    const r = await replyToRobot('pb-one', 'Good night!')
    expect(r).toMatchObject({ command: 'own', say: 'Good night.', after: 'sleep' })
    expect(calls).toEqual([{ url: 'http://home.test/lights', method: 'POST', body: '{"on":false}' }])
    expect(pendingReminders({ robotId: 'pb-one', kind: 'alarm' })).toHaveLength(1)
    // Said twice, there is still one alarm.
    await replyToRobot('pb-one', 'good night')
    expect(pendingReminders({ robotId: 'pb-one', kind: 'alarm' })).toHaveLength(1)
  })

  it('says the answer of a built-in command after its own', async () => {
    teach({ phrases: ['good morning'], reply: 'Morning!', steps: [{ do: 'ask', text: 'Flip a coin' }] })
    expect((await replyToRobot('pb-one', 'good morning')).say).toMatch(/^Morning! .+/)
  })

  it('does the rest when one address fails, and says so', async () => {
    broken = ['heater']
    teach({ reply: 'All off.', failed: 'The heater is still on.', steps: [{ do: 'call', method: 'GET', url: 'http://home.test/heater', body: '' }, { do: 'call', method: 'GET', url: 'http://home.test/lamp', body: '' }] })
    const r = await replyToRobot('pb-one', 'good night')
    expect(calls).toHaveLength(2)
    expect(r).toMatchObject({ say: 'All off. The heater is still on.', expression: 'confused' })
  })

  it('does not claim it worked when nothing did', async () => {
    broken = ['lamp']
    teach({ reply: 'Lights on!', steps: [{ do: 'call', method: 'GET', url: 'http://home.test/lamp', body: '' }] })
    expect((await replyToRobot('pb-one', 'good night')).say).not.toContain('Lights on')
  })

  it('still runs one from before there were steps', async () => {
    updateSection('own', { commands: [{ id: 'old', phrases: ['how warm is it inside'], reply: 'It is {result}.', expression: 'happy', chest: 'check', gesture: 'none', url: 'http://home.test/warm', method: 'GET', body: '', failed: '' }] } as never)
    expect((await replyToRobot('pb-one', 'how warm is it inside')).say).toBe('It is 21 degrees.')
  })

  it('does nothing for real when it is only tried in the portal', async () => {
    teach({ steps: [{ do: 'alarm', at: '07:00', workdays: false }, { do: 'call', method: 'GET', url: 'http://home.test/lamp', body: '' }] })
    const tried = await previewReply('good night', 'pb-one')
    expect(tried).toMatchObject({ command: 'own', say: 'Good night.' })
    expect(tried.note).toContain('sets an alarm for 07:00')
    expect(calls).toEqual([])
    expect(pendingReminders({ robotId: 'pb-one' })).toEqual([])
  })
})

describe('a command with a time of its own', () => {
  const friday = (h: number, m: number) => new Date(2026, 0, 2, h, m)

  it('runs once on its days, also a few minutes late, and never on the others', async () => {
    teach({ at: '22:30', days: [5], reply: 'Time for bed.' })
    await tickRoutines(friday(22, 29))
    expect(saysOf('pb-one')).toEqual([])
    await tickRoutines(friday(22, 32))
    await tickRoutines(friday(22, 33))
    expect(saysOf('pb-one')).toEqual(['Time for bed.'])
    await tickRoutines(new Date(2026, 0, 3, 22, 30))
    expect(saysOf('pb-one')).toHaveLength(1)
    await tickRoutines(new Date(2026, 0, 9, 22, 30))
    expect(saysOf('pb-one')).toHaveLength(2)
  })

  it('is not made up for hours later', async () => {
    teach({ at: '22:30', days: [5] })
    await tickRoutines(friday(23, 30))
    expect(saysOf('pb-one')).toEqual([])
  })

  it('runs on the robot that was picked', async () => {
    robot('pb-two', 2)
    teach({ at: '22:30', days: [5], robot: 'pb-two', steps: [{ do: 'alarm', at: '07:00', workdays: false }] })
    await tickRoutines(friday(22, 30))
    expect(saysOf('pb-one')).toEqual([])
    expect(saysOf('pb-two')).toHaveLength(1)
    expect(pendingReminders({ robotId: 'pb-two', kind: 'alarm' })).toHaveLength(1)
  })

  it('goes quiet only after it has spoken', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    updateSection('sound', { mode: 'normal' }, 'pb-one')
    teach({ at: '22:30', days: [5], steps: [{ do: 'mode', mode: 'dnd', minutes: 0 }] })
    await tickRoutines(friday(22, 30))
    expect(saysOf('pb-one')).toEqual(['Good night.'])
    expect(settingsFor('pb-one').sound.mode).toBe('normal')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(settingsFor('pb-one').sound.mode).toBe('dnd')
  })
})

describe('the next time an alarm can ring', () => {
  it('is today or tomorrow, and with "weekdays" not on a weekend', () => {
    const friday = new Date(2026, 0, 2, 22, 0)
    expect(nextAt('23:00', true, friday)?.getDate()).toBe(2)
    expect(nextAt('07:00', false, friday)?.getDate()).toBe(3)
    expect(nextAt('07:00', true, friday)).toBeNull()
  })
})
