// The drawings that go with an answer: the right one, the same as what it says, and only on a robot that can.
import { freshData, secretOf } from './setup'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { numberWords } from '../../shared/commands'
import type { Command } from '../../shared/protocol'
import type { Sketch } from '../../shared/sketch'
import { stopMusicIn } from '../../server/utils/music'
import { addReminder } from '../../server/utils/reminders'
import { respond } from '../../server/utils/respond'
import { announce, pair, takeCommands, touchRobot } from '../../server/utils/robots'
import { updateSection } from '../../server/utils/settings'
import { alert } from '../../server/utils/notify'
import { sketches } from '../../shared/sketch'
import { tickTickers } from '../../server/utils/ticker'

;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => readdirSync('personalities'), getItem: async (key: string) => readFileSync(join('personalities', key), 'utf8') })

const [ID, OLD] = ['pb-new', 'pb-old']
const ask = async (text: string, id = ID) => {
  const r = await respond(id, text)
  return { say: r.say, card: r.card, sketch: r.card?.sketch as Sketch }
}

beforeEach(() => {
  freshData()
  updateSection('quirks', { enabled: false })
  updateSection('weather', { latitude: -26.2, longitude: 28.05 })
  updateSection('clock', { timeZone: 'Africa/Johannesburg' })
  pair(ID, announce({ id: ID, secret: secretOf(1), firmware: 'sim', capabilities: { audio: 'i2s', ticker: 1, sketches: 1 } }, undefined).code!)
  pair(OLD, announce({ id: OLD, secret: secretOf(2), firmware: 'sim', capabilities: { audio: 'i2s', ticker: 1 } }, undefined).code!)
  for (const id of [ID, OLD]) touchRobot(id, { mode: 'idle' }, undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('drawings with an answer', () => {
  it('shows what it says: a die, a coin, a hand, a number', async () => {
    for (let i = 0; i < 8; i++) {
      const dice = await ask('roll a dice')
      expect(dice.sketch.kind).toBe('dice')
      expect(dice.say.toLowerCase()).toContain(numberWords(dice.sketch.n))
      const coin = await ask('flip a coin')
      expect(coin.say.toLowerCase()).toContain(coin.sketch.n ? 'heads' : 'tails')
      const hand = await ask('rock!')
      expect(hand.say.toLowerCase()).toContain(['rock', 'paper', 'scissors'][hand.sketch.n]!)
      const n = await ask('pick a number between 1 and 100')
      expect(n.say.toLowerCase()).toContain(numberWords(n.sketch.n))
    }
    expect((await ask('magic eight ball, will it work?')).sketch).toMatchObject({ kind: 'ball' })
  })

  it('points the way in guess the number', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5) // it thinks of 51
    await ask('let\'s play guess the number')
    expect((await ask('twenty')).sketch).toMatchObject({ kind: 'guess', n: 20, of: 1 })
    expect((await ask('eighty')).sketch).toMatchObject({ kind: 'guess', n: 80, of: -1 })
    expect((await ask('fifty one')).sketch).toMatchObject({ kind: 'guess', n: 51, of: 0 })
  })

  it('counts days, glasses of water and quiz answers', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T10:00:00Z') })
    touchRobot(ID, { mode: 'idle' }, undefined)
    expect((await ask('how many days until christmas?')).sketch).toMatchObject({ kind: 'days', n: 24, label: 'CHRISTMAS' })
    expect((await ask('I drank a glass of water')).sketch).toMatchObject({ kind: 'water', n: 1, from: 0, of: 8 })
    expect((await ask('I drank two glasses of water')).sketch).toMatchObject({ kind: 'water', n: 3, from: 1 })
    expect((await ask('how much water have I had?')).sketch).toMatchObject({ kind: 'water', n: 3, from: 3 })
    await ask('quiz me on space')
    const s = (await ask('a')).sketch
    expect(s).toMatchObject({ kind: 'score', n: s.from })
  })

  it('knows where the sun and the moon stand, and what time it is in Tokyo', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T10:00:00Z') })
    touchRobot(ID, { mode: 'idle' }, undefined)
    const up = await ask('when is sunrise?')
    expect(up.sketch).toMatchObject({ kind: 'sun', label: 'SUNRISE' })
    expect(up.sketch.n).toBe(up.sketch.from)
    expect(up.sketch.lines![0]).toMatch(/^5:\d\d$/)
    const down = await ask('when is sunset?')
    expect(down.sketch.n).toBe(down.sketch.of)
    expect((await ask('how long is the day today?')).sketch).toMatchObject({ n: 720, lines: [expect.stringMatching(/^13H \d+M$/)] })
    // (South of the equator the moon grows from the left.)
    expect((await ask('what\'s the moon doing?')).sketch).toMatchObject({ kind: 'moon', from: 1 })
    updateSection('weather', { latitude: 52, longitude: 5 })
    expect((await ask('what\'s the moon doing?')).sketch).toMatchObject({ kind: 'moon', from: 0 })
    expect((await ask('what time is it in tokyo?')).sketch).toMatchObject({ kind: 'clock', n: 19 * 60, label: 'TOKYO' })
  })

  it('leaves out what a robot can not draw, or was told not to', async () => {
    expect((await ask('roll a dice', OLD)).card).toBeUndefined()
    updateSection('face', { sketches: false }, ID)
    expect((await ask('roll a dice')).card).toBeUndefined()
  })

  it('rings an alarm clock on the face when an alarm goes off', async () => {
    const card = sketches.alarm('7:00', 'work')
    for (const id of [ID, OLD]) await alert({ kind: 'alarm', text: 'Good morning', robotId: id, card, phone: false })
    const said = (id: string) => takeCommands(id).map((c) => c.payload as Command).find((c) => c.type === 'say') as { card?: { sketch?: Sketch } } | undefined
    expect(said(ID)?.card?.sketch).toMatchObject({ kind: 'alarm', lines: ['7:00'], label: 'WORK' })
    expect(said(OLD)?.card).toBeUndefined()
  })

  it('shows when the music stops for a moment only, and then the timer again', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
    const told = (id = ID) => {
      for (const r of [ID, OLD]) touchRobot(r, { mode: 'idle' }, undefined)
      tickTickers()
      return takeCommands(id).map((c) => c.payload).filter((c) => c.type === 'ticker')
    }
    addReminder({ robotId: ID, kind: 'timer', text: 'tea', dueAt: new Date(Date.now() + 600_000), seconds: 600 })
    expect(told()).toMatchObject([{ kind: 'timer' }])
    vi.setSystemTime(Date.now() + 1000)
    stopMusicIn(ID, 1800)
    stopMusicIn(OLD, 1800)
    expect(told()).toMatchObject([{ kind: 'music', total: 1800, seconds: 15 }])
    expect(told(OLD)).toEqual([])
    vi.setSystemTime(Date.now() + 16_000)
    expect(told()).toMatchObject([{ kind: 'timer' }])
    stopMusicIn(ID, null)
    expect(told()).toEqual([])
  })
})
