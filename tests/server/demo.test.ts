import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildShow, privateCommand, showMs, showProblem } from '../../shared/demo'
import { commandSchema } from '../../shared/protocol'
import { defaultReplies } from '../../shared/replies'
import { demoFor, demoLeftovers, noteDemo, playShow, startDemo, stopDemo, tickDemo, tidyDemo } from '../../server/utils/demo'
import { keepMemory } from '../../server/utils/memory'
import { alert, flushHeld, heldFor } from '../../server/utils/notify'
import { demoReadiness } from '../../server/utils/ready'
import { ensureVirtual } from '../../server/utils/virtual'
import { pendingReminders } from '../../server/utils/reminders'
import { replyToRobot } from '../../server/utils/respond'
import { announce, commandHistory, getRobot, pair, queueCommand, takeCommands, touchRobot } from '../../server/utils/robots'
import { getSettings, robotConfig, settingsFor, updateSection } from '../../server/utils/settings'
import { useDb } from '../../server/utils/db'

// No speech service and no AI in tests: replies come without a voice.
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

/** Whether what was said is one of the lines under a reply key (names are filled in, so compare loosely). */
const isLine = (key: string, text: string) =>
  defaultReplies[key]!.some((line) => new RegExp(`^${line.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+')}$`, 'i').test(text))

const robot = () => getRobot('pb-one')!
const said = () => commandHistory('pb-one', 50, undefined, true).filter((c) => c.type === 'say').map((c) => (c.payload as { text: string }).text)

beforeEach(() => {
  freshData()
  pair('pb-one', announce({ id: 'pb-one', secret: secretOf(1), capabilities: { show: true } }, undefined).code!)
  touchRobot('pb-one', { mode: 'idle' }, undefined)
  updateSection('ai', { provider: 'none' })
})

describe('the show', () => {
  it('is a score the robot can play, of about a minute, whatever the owner typed', () => {
    for (const options of [{}, { clockFace: 'nope' }, { greeting: 'A VERY LONG GREETING INDEED', message: 'x'.repeat(200), farewell: '' }, { acts: ['hello', 'dance'] }]) {
      const score = buildShow(options as Parameters<typeof buildShow>[0])
      expect(showProblem(score)).toBeNull()
      expect(JSON.stringify(score).length).toBeLessThan(6000)
      expect(commandSchema.safeParse({ type: 'show', score }).success).toBe(true)
    }
    const whole = showMs(buildShow())
    expect(whole).toBeGreaterThan(45_000)
    expect(whole).toBeLessThan(100_000)
    expect(buildShow({ acts: ['hello', 'dance'] }).map((a) => a.k)).toEqual(['hello', 'dance'])
    // The clock act is marked, so a robot that hasn't been told the time skips it.
    expect(buildShow().find((a) => a.k === 'clock')?.n).toBe('clock')
  })

  it('goes to the robot with its settings during a demo, and can be asked for by voice', async () => {
    expect(robotConfig(settingsFor(robot().id)).demo).toEqual({ on: false })
    startDemo()
    const config = robotConfig(settingsFor(robot().id), { demo: true })
    expect(config.demo.on).toBe(true)
    expect(showProblem(config.demo.score!)).toBeNull()
    expect(config.face.sleepAfterMinutes).toBe(0)
    expect(config.face.brightness).toBe(100)
    const answer = await replyToRobot('pb-one', 'show them what you can do')
    expect(isLine('show', answer.say)).toBe(true)
    // The show starts once it has said so.
    await vi.waitFor(() => expect(commandHistory('pb-one', 50, undefined, true).some((c) => c.type === 'show')).toBe(true), { timeout: 5000 })
  })

  it('is refused kindly by a robot that is too old to play one', async () => {
    pair('pb-old', announce({ id: 'pb-old', secret: secretOf(2) }, undefined).code!)
    touchRobot('pb-old', { mode: 'idle' }, undefined)
    expect(() => playShow('pb-old')).toThrow()
    const answer = await replyToRobot('pb-old', 'do your show')
    expect(isLine('show_cant', answer.say)).toBe(true)
  })
})

describe('when a demo is on', () => {
  it('follows the switch, its time limit, and a robot that is away from home', () => {
    expect(demoFor(robot()).on).toBe(false)
    startDemo(2)
    expect(demoFor(robot())).toMatchObject({ on: true, why: 'switch' })
    updateSection('demo', { until: new Date(Date.now() - 1000).toISOString() })
    expect(demoFor(robot()).on).toBe(false)
    tickDemo()
    expect(getSettings().demo.on).toBe(false)
    touchRobot('pb-one', { mode: 'idle', link: 'away' }, undefined)
    expect(demoFor(robot())).toMatchObject({ on: true, why: 'away' })
    updateSection('demo', { whenAway: false })
    expect(demoFor(robot()).on).toBe(false)
  })

  it('keeps the owner\'s things to itself when asked out loud', async () => {
    await replyToRobot('pb-one', 'remind me tomorrow at nine to call the dentist')
    keepMemory('pb-one', 'My bank card number ends in 4321')
    startDemo()
    noteDemo(robot())
    for (const heard of ['what are my reminders', 'what is on my calendar today', 'what do you know about me', 'what is on my shopping list']) {
      const answer = await replyToRobot('pb-one', heard)
      expect(isLine('private', answer.say), `${heard}: ${answer.say}`).toBe(true)
    }
    expect(said().join(' ')).not.toMatch(/dentist|4321/)
    // Harmless things still work, and so does a short timer or reminder made in front of the audience.
    expect(isLine('private', (await replyToRobot('pb-one', 'what time is it')).say)).toBe(false)
    await replyToRobot('pb-one', 'set a timer for 2 minutes')
    expect(pendingReminders({ robotId: 'pb-one', kind: 'timer' })).toHaveLength(1)
  })

  it('does not count down to a birthday for the room, but still does to Christmas and to its own', async () => {
    await replyToRobot('pb-one', "Sam's birthday is on the 3rd of March")
    updateSection('quirks', { ownerBirthday: '05-17' })
    expect(isLine('days_until', (await replyToRobot('pb-one', "how many days until Sam's birthday")).say)).toBe(true)
    startDemo()
    noteDemo(robot())
    const pinned = useDb().prepare("SELECT value FROM kv WHERE key = 'countdown'").get()
    for (const heard of ["how many days until Sam's birthday", 'how long until my birthday', "count down to Sam's birthday", 'count down to my birthday']) {
      const answer = await replyToRobot('pb-one', heard)
      expect(isLine('private', answer.say), `${heard}: ${answer.say}`).toBe(true)
      // Nothing shows the number on the chest either.
      expect(answer.then ?? []).toHaveLength(0)
    }
    expect(useDb().prepare("SELECT value FROM kv WHERE key = 'countdown'").get()).toEqual(pinned)
    for (const heard of ['how many days until christmas', 'how many days until your birthday']) {
      const answer = await replyToRobot('pb-one', heard)
      expect(isLine('private', answer.say), `${heard}: ${answer.say}`).toBe(false)
    }
    // With memories not kept private in this demo, birthdays are not either.
    updateSection('demo', { hide: { ...getSettings().demo.hide, memory: false } })
    expect(isLine('private', (await replyToRobot('pb-one', "how many days until Sam's birthday")).say)).toBe(false)
  })

  it('only lets a guest make a reminder that will go off soon', () => {
    const hide = getSettings().demo.hide
    expect(privateCommand('remind_set', hide, { minutes: 5 })).toBe(false)
    expect(privateCommand('remind_set', hide, { minutes: 600 })).toBe(true)
    expect(privateCommand('remind_set', { ...hide, reminders: false }, { minutes: 600 })).toBe(false)
    expect(privateCommand('time', hide)).toBe(false)
    expect(privateCommand('update_self', { ...hide, reminders: false, calendar: false, lists: false, memory: false, messages: false })).toBe(true)
  })

  it('holds private alerts until the demo is over, and lets a timer through', async () => {
    startDemo()
    noteDemo(robot())
    await alert({ kind: 'reminder', text: 'Take the pills', robotId: 'pb-one' })
    await alert({ kind: 'calendar', text: 'Salary review at three', robotId: 'pb-one' })
    await alert({ kind: 'timer', text: 'Tea', robotId: 'pb-one' })
    expect(said().join(' ')).not.toMatch(/pills|Salary/)
    expect(said().join(' ')).toMatch(/Tea/i)
    expect(heldFor('pb-one')).toHaveLength(2)
    await flushHeld()
    expect(heldFor('pb-one')).toHaveLength(2)
    stopDemo()
    noteDemo(robot())
    await flushHeld()
    expect(heldFor('pb-one')).toHaveLength(0)
    expect(said().join(' ')).toMatch(/pills/)
  })

  it('drops a button pressed half a minute ago when the hotspot comes back', () => {
    takeCommands('pb-one')
    const old = new Date(Date.now() - 40_000).toISOString()
    for (const [command, source] of [[{ type: 'expression', name: 'happy' }, 'portal'], [{ type: 'say', text: 'an alert' }, 'system'], [{ type: 'reboot' }, 'portal']] as const) {
      const record = queueCommand('pb-one', command, source)
      useDb().prepare('UPDATE commands SET created_at = ? WHERE id = ?').run(old, record.id)
    }
    queueCommand('pb-one', { type: 'expression', name: 'wink' }, 'portal')
    expect(takeCommands('pb-one', true).map((c) => c.type)).toEqual(['say', 'reboot', 'expression'])
  })

  it('can clear away what the audience said afterwards', async () => {
    startDemo()
    noteDemo(robot())
    await replyToRobot('pb-one', 'hello')
    await replyToRobot('pb-one', 'remind me in ten minutes to clap')
    stopDemo()
    noteDemo(robot())
    const left = demoLeftovers('pb-one')!
    expect(left.conversations).toBeGreaterThan(0)
    expect(left.reminders).toBe(1)
    expect(tidyDemo('pb-one')).toMatchObject({ reminders: 1 })
    expect(pendingReminders({ robotId: 'pb-one' })).toHaveLength(0)
    expect(demoLeftovers('pb-one')?.conversations ?? 0).toBe(0)
  })
})

describe('"ready to demo?"', () => {
  it('says what is in order and what to fix, in plain words', async () => {
    const before = await demoReadiness()
    expect(before.robots).toHaveLength(1)
    const items = [...before.robots[0]!.items, ...before.server]
    expect(items.every((i) => i.label && i.detail && ['good', 'warn', 'bad', 'info'].includes(i.state))).toBe(true)
    expect(items.find((i) => i.key === 'show')?.state).toBe('good')
    expect(items.find((i) => i.key === 'on')?.state).toBe('good')
    // An older robot is told to update first.
    pair('pb-old', announce({ id: 'pb-old', secret: secretOf(2) }, undefined).code!)
    const after = await demoReadiness()
    expect(after.robots.find((r) => r.id === 'pb-old')!.items.find((i) => i.key === 'show')?.state).toBe('bad')
  })

  it('lists the virtual robot as a place to rehearse, with no Wi-Fi or away address to check', async () => {
    const page = ensureVirtual('0.13.0')
    announce({ id: page.id, secret: page.secret, board: 'virtual', firmware: '0.13.0', capabilities: { virtual: true, show: true, matrix: 'max7219', servos: true } }, undefined)
    touchRobot(page.id, { mode: 'idle' }, undefined)
    const it_ = (await demoReadiness()).robots.find((r) => r.id === page.id)!
    expect(it_.canShow).toBe(true)
    expect(it_.items.map((i) => i.key)).toContain('virtual')
    expect(it_.items.some((i) => i.key === 'away' || i.key === 'wifi')).toBe(false)
    expect(it_.verdict).toBe('ready')
  })
})
