// The touch buttons: every action means what its name says, on/off actions know which way to go,
// and a press does one thing once.
import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buttonActionGroups, buttonActions, buttonKeys, buttonPinTrouble, buttonSettings, defaultButtons, pressKeys, restsHighByDefault, robotButtons, slotUsed, tapWaits } from '../../shared/buttons'
import type { ButtonSlot } from '../../shared/buttons'
import { boards, sharesTalkButton } from '../../shared/boards'
import { understand } from '../../shared/understand'
import { buttonPending, onButton, phraseFor, tryButton } from '../../server/utils/buttons'
import { closeDb, kvSet, migrations, useDb } from '../../server/utils/db'
import { activeGame } from '../../server/utils/games'
import { alert, isRinging } from '../../server/utils/notify'
import { announce, commandHistory, conversations, getRobot, pair, touchRobot } from '../../server/utils/robots'
import { robotConfig, settingsFor, updateSection } from '../../server/utils/settings'

vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

const id = 'pb-one'
const robot = () => getRobot(id)
const slot = (what: string, text = ''): ButtonSlot => ({ do: what, text })
const set = (button: 'left' | 'center' | 'right', press: 'tap' | 'double' | 'triple' | 'hold', s: ButtonSlot) => {
  const now = settingsFor(null).buttons
  updateSection('buttons', { [button]: { ...now[button], [press]: s } })
}
const heard = () => conversations(id).map((c) => c.heard).reverse()

beforeEach(() => {
  freshData()
  pair(id, announce({ id, secret: secretOf(1), capabilities: { audio: 'i2s' } }, undefined).code!)
  touchRobot(id, { mode: 'idle' }, undefined)
})

describe('the list of actions', () => {
  // Where the command an action's sentence is understood as has another name than the action.
  const means: Record<string, string> = {
    dnd: 'mode_dnd', 'dnd off': 'mode_normal', focus: 'focus_start', 'focus off': 'focus_stop', guard: 'guard_start', 'guard off': 'guard_stop',
    lamp: 'lamp_on', 'lamp off': 'lamp_off', music: 'music_play', 'music off': 'music_stop', quiz: 'quiz_start', shopping: 'list_read',
    stopwatch: 'stopwatch_start', 'stopwatch off': 'stopwatch_stop', timer_5: 'timer_set', timer_25: 'timer_set', water: 'water_add',
  }
  it('every sentence is understood as the command it stands for', () => {
    const got: Record<string, string> = {}
    for (const a of buttonActions) {
      expect(Boolean(a.robot) !== Boolean(a.phrase), a.key).toBe(true)
      for (const [name, phrase] of [[a.key, a.phrase], [`${a.key} off`, a.off]] as const) {
        if (phrase) got[name] = understand(phrase, { robotName: 'Pico', personalityNames: ['Pico', 'Grumble', 'Moss'] })?.matches.map((m) => m.key).join('+') ?? 'ai'
      }
    }
    expect(got).toEqual(Object.fromEntries(Object.keys(got).map((k) => [k, means[k] ?? k])))
  })

  it('has unique keys, a group that exists, and defaults that are on it', () => {
    expect(new Set(buttonActions.map((a) => a.key)).size).toBe(buttonActions.length)
    for (const a of buttonActions) expect(buttonActionGroups).toContain(a.group)
    expect(buttonSettings.parse(defaultButtons)).toEqual(defaultButtons)
    expect(defaultButtons.right.tap.do).toBe('talk')
    // Tap to talk never waits for a second tap.
    expect(defaultButtons.right.double.do).toBe('converse')
    expect(tapWaits(defaultButtons.right)).toBe(false)
    expect(tapWaits({ ...defaultButtons.right, double: slot('time') })).toBe(true)
    expect(tapWaits({ ...defaultButtons.right, tap: slot('time') })).toBe(true)
    expect(buttonSettings.safeParse({ ...defaultButtons, left: { ...defaultButtons.left, tap: slot('explode') } }).success).toBe(false)
  })

  it('tells the robot what to do itself, what to ask, and leaves out what does nothing', () => {
    expect(robotButtons(defaultButtons)).toEqual({
      left: { tap: 'ask', double: 'ask', triple: 'ask', hold: 'ask' }, center: { tap: 'ask', double: 'ask', triple: 'ask', hold: 'ask' }, right: { tap: 'talk', double: 'converse', hold: 'mute' }, gap: 350, hold: 700,
    })
    // A robot from before conversations: its single tap must not start waiting for a second one.
    expect(robotButtons(defaultButtons, false).right).toEqual({ tap: 'talk', hold: 'mute' })
    set('left', 'tap', slot('say', ''))
    expect(slotUsed(settingsFor(null).buttons.left.tap)).toBe(false)
    const cfg = robotConfig(settingsFor(null)) as unknown as { buttons: { left: object } }
    expect(cfg.buttons.left).toEqual({ double: 'ask', triple: 'ask', hold: 'ask' })
  })
})

describe('buttons saved before conversations', () => {
  it('get the double tap where the page had written down "nothing", and nowhere else', () => {
    const old = { ...defaultButtons, right: { ...defaultButtons.right, double: slot('none') } }
    updateSection('buttons', old)
    updateSection('buttons', { right: { ...old.right, tap: slot('time') } }, id)
    const step = migrations.findIndex((m) => typeof m === 'function' && String(m).includes('converse'))
    useDb().exec(`PRAGMA user_version = ${step}`)
    closeDb()
    expect(settingsFor(null).buttons).toEqual(defaultButtons)
    expect(settingsFor(id).buttons.right).toMatchObject({ tap: slot('time'), double: slot('none') })
  })
})

describe('the pins', () => {
  it('a button on IO0 has to rest high on an ESP32-S3', () => {
    expect(buttonPinTrouble('esp32s3', { left: 43, right: 0 }, [])).toContain('IO0')
    expect(buttonPinTrouble('esp32s3', { left: 43, right: 0 }, ['right'])).toBeNull()
    expect(buttonPinTrouble('rp2', { left: 0 }, [])).toBeNull()
    for (const b of boards) {
      const pins = Object.fromEntries(buttonKeys.map((k) => [k, b.pins[`btn_${k}`]!]))
      if (b.family === 'esp32s3') expect(buttonPinTrouble(b.family, pins, restsHighByDefault(b.pins)), b.key).toBeNull()
    }
  })
  it('may share the talk button\'s pin, one of them', () => {
    expect(sharesTalkButton(['talk_button', 'btn_right'])).toBe(true)
    expect(sharesTalkButton(['talk_button', 'btn_right', 'btn_left'])).toBe(false)
    expect(sharesTalkButton(['btn_left', 'btn_right'])).toBe(false)
    expect(sharesTalkButton(['enc_sw', 'btn_right'])).toBe(false)
  })
})

describe('a press', () => {
  it('is answered as if its sentence was spoken', async () => {
    await onButton(robot(), 'left,double,ask')
    expect(heard()).toEqual(['what time is it?'])
    expect(commandHistory(id).some((c) => c.type === 'say')).toBe(true)
    expect(buttonPending(id)).toBe(false)
  })

  it('goes by the settings of now, and ignores what it does not know', async () => {
    set('left', 'double', slot('say', 'flip a coin'))
    await onButton(robot(), 'left,double,ask')
    expect(heard()).toEqual(['flip a coin'])
    // Handed to the robot meanwhile, or done by it, or its show ended by it: nothing for the server.
    set('left', 'double', slot('mute'))
    for (const d of ['left,double,ask', 'right,tap,talk', 'center,tap,show', 'nose,tap,ask', 'left,quadruple,ask', '', 'left']) await onButton(robot(), d)
    expect(heard()).toHaveLength(1)
  })

  it('silences what is ringing, and does nothing else', async () => {
    await alert({ kind: 'timer', text: 'Pasta', robotId: id, ring: true })
    await onButton(robot(), 'left,double,ask')
    expect(isRinging(id)).toBe(false)
    expect(heard()).toEqual([])
    await onButton(robot(), 'left,double,ask')
    expect(heard()).toHaveLength(1)
  })

  it('pressed again while it is still being answered counts once', async () => {
    const both = [onButton(robot(), 'left,double,ask'), onButton(robot(), 'left,double,ask'), onButton(robot(), 'center,triple,ask')]
    expect(buttonPending(id)).toBe(true)
    await Promise.all(both)
    expect(heard()).toEqual(['what time is it?', 'tell me a joke'])
    expect(buttonPending(id)).toBe(false)
  })

  it('switches off what is on', async () => {
    touchRobot(id, { mode: 'idle', present: true }, undefined) // (guarding takes a presence sensor)
    expect(phraseFor(slot('focus'), id)).toBe('start a focus session')
    await onButton(robot(), 'center,hold,ask')
    expect(phraseFor(slot('focus'), id)).toBe('stop the focus session')
    await onButton(robot(), 'center,hold,ask')
    expect(phraseFor(slot('focus'), id)).toBe('start a focus session')
    for (const [key, off] of [['stopwatch', 'stop the stopwatch'], ['dnd', 'back to normal'], ['guard', 'stand down']] as const) {
      await tryButton(robot(), slot(key))
      expect(phraseFor(slot(key), id), key).toBe(off)
      await tryButton(robot(), slot(key))
      expect(phraseFor(slot(key), id), key).not.toBe(off)
    }
    kvSet(`lamp:${id}`, 1) // (it lights up a moment after the words)
    expect(phraseFor(slot('lamp'), id)).toBe('lamp off')
  })

  it('opens the microphone when it asked something back', async () => {
    await tryButton(robot(), slot('riddle'))
    expect(commandHistory(id).some((c) => c.type === 'listen')).toBe(true)
  })

  it('is not taken for an answer in a game', async () => {
    for (const game of ['quiz', 'riddle']) {
      await tryButton(robot(), slot(game))
      expect(activeGame(id), game).toBeTruthy()
      await tryButton(robot(), slot('say', 'flip a coin'))
      expect(conversations(id)[0], game).toMatchObject({ heard: 'flip a coin' })
      expect(activeGame(id), game).toBeNull()
    }
  })

  it('runs a command of your own, and looks puzzled when that is gone', async () => {
    updateSection('own', { commands: [{ id: 'lights', phrases: ['movie time'], reply: 'Dimming the lights.', expression: 'happy', chest: 'happy', gesture: 'none', url: '', method: 'GET', body: '', failed: '' }] })
    await tryButton(robot(), slot('own:lights'))
    expect(conversations(id)[0]).toMatchObject({ heard: 'movie time', reply: 'Dimming the lights.' })
    await tryButton(robot(), slot('own:gone'))
    expect(commandHistory(id)[0]).toMatchObject({ type: 'expression', payload: { name: 'confused' } })
  })

  it('tried from the portal does what the robot would do itself', async () => {
    const before = settingsFor(id)
    await tryButton(robot(), slot('mute'))
    expect(settingsFor(id).sound.muted).toBe(!before.sound.muted)
    await tryButton(robot(), slot('quieter'))
    expect(settingsFor(id).voice.volume).toBe(before.voice.volume - 10)
    await tryButton(robot(), slot('talk'))
    expect(commandHistory(id)[0]!.type).toBe('listen')
    kvSet('stopwatch:pb-one', null)
    for (const p of pressKeys) await tryButton(robot(), slotUsed(defaultButtons.right[p]) ? slot('stop') : slot('none'))
  })
})
