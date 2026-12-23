import { freshData, secretOf, statusOf } from './setup'
import { beforeEach, describe, expect, it } from 'vitest'
import { announce, commandHistory, finishCommand, getRobot, listRobots, pair, queueCommand, removeRobot, takeCommands, touchRobot } from '../../server/utils/robots'
import { kvGet, kvSet, useDb } from '../../server/utils/db'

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

  it('does not let a stranger knock a paired, switched-on robot off', () => {
    paired('pb-one')
    touchRobot('pb-one', { mode: 'idle' }, '10.0.0.5')
    expect(statusOf(() => announce(hello('pb-one', 2), '10.0.0.66'))).toBe(409)
    const robot = getRobot('pb-one')
    expect(robot.status).toBe('paired')
    // Its own secret still works.
    expect(announce(hello('pb-one', 1), '10.0.0.5').status).toBe('paired')
  })

  it('lets a re-flashed robot (new secret) ask to be paired again once the old one has gone quiet', () => {
    paired('pb-one')
    useDb().prepare('UPDATE robots SET last_seen = ? WHERE id = ?').run(new Date(Date.now() - 60_000).toISOString(), 'pb-one')
    const a = announce(hello('pb-one', 2), '10.0.0.5')
    expect(a.status).toBe('pending')
    expect(a.code).toMatch(/^\d{4}$/)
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

  it('gives the robot a Wi-Fi password but never shows it in the history, and forgets it afterwards', () => {
    paired('pb-one')
    takeCommands('pb-one')
    const queued = queueCommand('pb-one', { type: 'wifi', ssid: 'Home', password: 'hunter2-wifi' })
    expect(JSON.stringify(commandHistory('pb-one'))).not.toContain('hunter2-wifi')
    const taken = takeCommands('pb-one').find((c) => c.id === queued.id)!
    expect(taken.payload).toMatchObject({ password: 'hunter2-wifi' })
    finishCommand('pb-one', queued.id, true)
    const stored = useDb().prepare('SELECT payload FROM commands WHERE id = ?').get(queued.id) as { payload: string }
    expect(stored.payload).not.toContain('hunter2-wifi')
    expect(JSON.parse(stored.payload)).toMatchObject({ type: 'wifi', ssid: 'Home' })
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
