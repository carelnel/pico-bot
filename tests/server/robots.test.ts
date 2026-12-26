import { freshData, secretOf, statusOf } from './setup'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announce, commandHistory, finishCommand, getRobot, listRobots, pair, queueCommand, removeRobot, robotSpeaks, takeCommands, touchRobot, updateRobot } from '../../server/utils/robots'
import { kvGet, kvSet, useDb } from '../../server/utils/db'
import { settingsFor, updateSection } from '../../server/utils/settings'

const hello = (id: string, n = 1) => ({ id, secret: secretOf(n), name: `Robot ${id}`, firmware: '0.10.0' })

/** Says hello and pairs it with the code it was given. */
function paired(id: string, n = 1) {
  const a = announce(hello(id, n), '10.0.0.5')
  pair(id, a.code!)
  return getRobot(id)
}

beforeEach(() => void freshData())

describe('pairing', () => {
  it('lists a new robot as waiting, with a 4-digit code that stays the same', () => {
    const a = announce(hello('pb-one'), '10.0.0.5')
    expect(a.status).toBe('pending')
    expect(a.code).toMatch(/^\d{4}$/)
    expect(announce(hello('pb-one'), '10.0.0.5').code).toBe(a.code)
  })

  it('pairs with the right code and tells the robot so', () => {
    const robot = paired('pb-one')
    expect(robot.status).toBe('paired')
    expect(announce(hello('pb-one'), '10.0.0.5')).toMatchObject({ status: 'paired' })
  })

  it('refuses a wrong code, and changes the code after a handful of guesses', () => {
    const a = announce(hello('pb-one'), '10.0.0.5')
    const wrong = a.code === '0000' ? '1111' : '0000'
    for (let i = 0; i < 5; i++) expect(statusOf(() => pair('pb-one', wrong))).toBe(400)
    expect(statusOf(() => pair('pb-one', wrong))).toBe(429)
    // The old code no longer works, whatever it was: nobody gets in by trying all 10,000.
    const now = announce(hello('pb-one'), '10.0.0.5').code!
    expect(getRobot('pb-one').status).toBe('pending')
    pair('pb-one', now)
    expect(getRobot('pb-one').status).toBe('paired')
  })

  it('leaves a paired robot exactly as it is when a hello arrives with its id and another secret', () => {
    paired('pb-one')
    queueCommand('pb-one', { type: 'expression', name: 'happy', seconds: 2 })
    for (const quiet of [false, true]) {
      // Switched on, or off for a while: it makes no difference.
      const lastSeen = new Date(Date.now() - (quiet ? 86_400_000 : 1000)).toISOString()
      useDb().prepare('UPDATE robots SET last_seen = ? WHERE id = ?').run(lastSeen, 'pb-one')
      const before = useDb().prepare('SELECT * FROM robots WHERE id = ?').get('pb-one')
      const a = announce({ ...hello('pb-one', 2), name: 'Mine now', firmware: '9.9.9' }, '10.0.0.66')
      expect(a).toMatchObject({ status: 'pending', name: 'Robot pb-one' })
      expect(a.code).toMatch(/^\d{4}$/)
      expect(useDb().prepare('SELECT * FROM robots WHERE id = ?').get('pb-one')).toEqual(before)
    }
    expect(listRobots('paired').map((r) => r.id)).toEqual(['pb-one'])
    // Its own secret still works, and its commands are still its own.
    expect(announce(hello('pb-one', 1), '10.0.0.5').status).toBe('paired')
    expect(takeCommands('pb-one').length).toBeGreaterThan(0)
  })

  it('lists the newcomer with those waiting, and gives it nothing until a person types its code', () => {
    paired('pb-one')
    const a = announce(hello('pb-one', 2), '10.0.0.66')
    // The same newcomer keeps its code from one hello to the next.
    expect(announce(hello('pb-one', 2), '10.0.0.66').code).toBe(a.code)
    const waiting = listRobots('pending')
    expect(waiting).toHaveLength(1)
    expect(waiting[0]).toMatchObject({ id: 'pb-one', status: 'pending', again: true, ip: '10.0.0.66', online: true })
    expect(JSON.stringify(waiting)).not.toContain(a.code!)
    // A wrong code changes nothing; after a handful the code is replaced.
    const wrong = a.code === '0000' ? '1111' : '0000'
    for (let i = 0; i < 5; i++) expect(statusOf(() => pair('pb-one', wrong))).toBe(400)
    expect(statusOf(() => pair('pb-one', wrong))).toBe(429)
    expect(getRobot('pb-one').status).toBe('paired')
    expect(announce(hello('pb-one', 1), '10.0.0.5').status).toBe('paired')
  })

  it('lets a robot whose storage was wiped take its place back once its code is typed', () => {
    paired('pb-one')
    updateRobot('pb-one', { name: 'Pico' })
    updateSection('voice', { volume: 40 }, 'pb-one')
    queueCommand('pb-one', { type: 'expression', name: 'happy', seconds: 2 })
    // Wiped: same chip, so the same id, and a secret made afresh.
    const a = announce(hello('pb-one', 2), '10.0.0.7')
    expect(a).toMatchObject({ status: 'pending', name: 'Pico' })
    const robot = pair('pb-one', a.code!)
    expect(robot).toMatchObject({ status: 'paired', name: 'Pico', ip: '10.0.0.7' })
    expect(settingsFor('pb-one').voice.volume).toBe(40)
    expect(announce(hello('pb-one', 2), '10.0.0.7').status).toBe('paired')
    expect(listRobots('pending')).toHaveLength(0)
    // Nothing queued for the old one is handed over, bar the hello it is greeted with.
    expect(takeCommands('pb-one').map((c) => c.type)).toEqual(['expression', 'gesture'])
    // The old secret is now the stranger: it waits, and can't push the robot out.
    expect(announce(hello('pb-one', 1), '10.0.0.5').status).toBe('pending')
    expect(announce(hello('pb-one', 2), '10.0.0.7').status).toBe('paired')
  })

  it('forgets a newcomer that stopped saying hello, and one whose robot was removed', () => {
    paired('pb-one')
    announce(hello('pb-one', 2), '10.0.0.66')
    const key = 'claim:pb-one'
    kvSet(key, { ...kvGet<Record<string, unknown>>(key, {}), seen: new Date(Date.now() - 2 * 3600_000).toISOString() })
    expect(listRobots('pending')).toHaveLength(0)
    // With nobody waiting, pairing a paired robot is a harmless "already done".
    expect(pair('pb-one', '0000').status).toBe('paired')
    announce(hello('pb-one', 2), '10.0.0.66')
    removeRobot('pb-one')
    expect(kvGet(key, null)).toBeNull()
  })

  it('stops a flood of made-up robots from filling the list', () => {
    let refused = 0
    for (let i = 0; i < 60; i++) if (statusOf(() => announce(hello(`pb-flood-${i}`, i), '10.0.0.9')) === 429) refused++
    expect(refused).toBe(20)
    expect(listRobots('pending')).toHaveLength(40)
  })

  it('forgets a removed robot\'s small notes as well', () => {
    paired('pb-one')
    paired('pb-two', 2)
    kvSet('focus:pb-one', { phase: 'focus' })
    kvSet('focus:pb-two', { phase: 'focus' })
    removeRobot('pb-one')
    expect(kvGet('focus:pb-one', null)).toBeNull()
    expect(kvGet('focus:pb-two', null)).not.toBeNull()
  })
})

describe('commands', () => {
  it('hands each robot only its own, once', () => {
    paired('pb-one')
    paired('pb-two', 2)
    queueCommand('pb-one', { type: 'identify' })
    queueCommand('pb-two', { type: 'sleep' })
    expect(takeCommands('pb-one').map((c) => c.type)).toContain('identify')
    expect(takeCommands('pb-one')).toHaveLength(0)
    expect(takeCommands('pb-two').map((c) => c.type)).toContain('sleep')
  })

  it.each(['wifi', 'wifi_join'] as const)('gives the robot a Wi-Fi password (%s) but never shows it in the history, and forgets it afterwards', (type) => {
    paired('pb-one')
    takeCommands('pb-one')
    const queued = queueCommand('pb-one', { type, ssid: 'Home', password: 'hunter2-wifi' })
    expect(JSON.stringify(commandHistory('pb-one'))).not.toContain('hunter2-wifi')
    const taken = takeCommands('pb-one').find((c) => c.id === queued.id)!
    expect(taken.payload).toMatchObject({ password: 'hunter2-wifi' })
    finishCommand('pb-one', queued.id, true)
    const stored = useDb().prepare('SELECT payload FROM commands WHERE id = ?').get(queued.id) as { payload: string }
    expect(stored.payload).not.toContain('hunter2-wifi')
    expect(JSON.parse(stored.payload)).toMatchObject({ type, ssid: 'Home' })
  })

  it('keeps a page of history to a sane size whatever is asked for', () => {
    paired('pb-one')
    for (let i = 0; i < 5; i++) queueCommand('pb-one', { type: 'identify' })
    expect(commandHistory('pb-one', -1).length).toBeGreaterThan(0)
    expect(commandHistory('pb-one', 2)).toHaveLength(2)
    expect(commandHistory('pb-one', Number.NaN).length).toBeLessThanOrEqual(50)
  })

  it('finishing a command only touches the robot it belongs to', () => {
    paired('pb-one')
    paired('pb-two', 2)
    const c = queueCommand('pb-one', { type: 'identify' })
    finishCommand('pb-two', c.id, false, 'not yours')
    expect(commandHistory('pb-one').find((x) => x.id === c.id)!.status).toBe('queued')
  })
})

describe('online', () => {
  afterEach(() => vi.useRealTimers())
  it('stays online while it plays a long answer (it cannot check in meanwhile), and not for ever', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    pair('pb-one', announce({ id: 'pb-one', secret: secretOf(1) }, undefined).code!)
    touchRobot('pb-one', { mode: 'idle' }, undefined)
    const after = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000)
    after(20)
    expect(getRobot('pb-one').online).toBe(false)
    touchRobot('pb-one', { mode: 'idle' }, undefined)
    // Handed 30 seconds of sound, in two pieces.
    robotSpeaks('pb-one', 10_000)
    robotSpeaks('pb-one', 20_000)
    after(28)
    expect(getRobot('pb-one').online).toBe(true)
    after(10)
    expect(getRobot('pb-one').online).toBe(true)
    after(10)
    expect(getRobot('pb-one').online).toBe(false)
    // Switched off in the middle of something very long: three minutes is the most it is given.
    touchRobot('pb-one', { mode: 'idle' }, undefined)
    for (let i = 0; i < 5; i++) robotSpeaks('pb-one', 120_000)
    after(170)
    expect(getRobot('pb-one').online).toBe(true)
    after(30)
    expect(getRobot('pb-one').online).toBe(false)
  })
})
