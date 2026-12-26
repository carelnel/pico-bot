import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { fromOverrides } from '../../shared/overrides'
import { isRobotKey, robotKeys, robotSections, splitPatch } from '../../shared/robotSettings'
import { defaultSettings } from '../../shared/settings'
import { makeBackup, restoreBackup } from '../../server/utils/backup'
import { phraseFor } from '../../server/utils/buttons'
import { personalityFor, voiceFor } from '../../server/utils/character'
import { closeDb, migrations, useDb } from '../../server/utils/db'
import { alert, heldFor, setSoundMode, tickSound } from '../../server/utils/notify'
import { announce, commandHistory, getRobot, pair, removeRobot, touchRobot } from '../../server/utils/robots'
import { respond } from '../../server/utils/respond'
import { anyRobot, baseSettings, copySettings, getSettings, publicSettings, robotConfig, robotSettings, settingsFor, updateSection } from '../../server/utils/settings'
import { ensureVirtual, forgetVirtualList } from '../../server/utils/virtual'

// No speech service in tests, and the built-in personalities straight from their folder.
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => readdirSync('personalities'), getItem: async (key: string) => readFileSync(join('personalities', key), 'utf8') })

const desk = 'pb-desk'
const shelf = 'pb-shelf'
const soundModeFor = (id: string) => settingsFor(id).sound.mode
let dir = ''
const add = (id: string, name: string, n: number) => {
  pair(id, announce({ id, secret: secretOf(n), firmware: '0.15.0' }, undefined).code!, name)
  touchRobot(id, { mode: 'idle' }, undefined)
}
beforeEach(() => {
  dir = freshData()
  forgetVirtualList()
  add(desk, 'Pico', 1)
  add(shelf, 'Botje', 2)
  updateSection('ai', { provider: 'none' })
})

describe('settings of one robot', () => {
  it('stay with that robot, and the other keeps its own', () => {
    updateSection('face', { theme: 'anime', eyeColor: '#ff00aa' }, desk)
    updateSection('wake', { enabled: true, model: 'alexa' }, desk)
    updateSection('wake', { enabled: true, engine: 'whisper', phrase: 'hey bot' }, shelf)
    updateSection('voice', { volume: 35 }, shelf)
    expect(settingsFor(desk).face).toMatchObject({ theme: 'anime', eyeColor: '#ff00aa' })
    expect(settingsFor(shelf).face.theme).toBe(defaultSettings.face.theme)
    expect(settingsFor(desk).wake.model).toBe('alexa')
    expect(settingsFor(shelf).wake).toMatchObject({ engine: 'whisper', phrase: 'hey bot' })
    expect(settingsFor(desk).voice.volume).toBe(defaultSettings.voice.volume)
    // What reaches the robots themselves differs too.
    expect(robotConfig(settingsFor(desk)).face.theme).toBe('anime')
    expect(robotConfig(settingsFor(shelf)).face.theme).toBe(defaultSettings.face.theme)
    expect(robotConfig(settingsFor(shelf)).voice.volume).toBe(35)
  })

  it('save the shared part of the same page for the whole house', () => {
    updateSection('ai', { provider: 'openai', openaiKey: 'sk-test', ownerName: 'Sam' }, desk)
    expect(settingsFor(desk).ai).toMatchObject({ provider: 'openai', openaiKey: 'sk-test' })
    expect(settingsFor(shelf).ai).toMatchObject({ provider: 'none', openaiKey: 'sk-test', ownerName: 'Sam' })
    updateSection('clock', { face: 'orbit', timeZone: 'Africa/Johannesburg' }, desk)
    expect(settingsFor(shelf).clock.timeZone).toBe('Africa/Johannesburg')
    expect(settingsFor(shelf).clock.face).toBe(defaultSettings.clock.face)
  })

  it('without a robot, hold for every robot', () => {
    updateSection('voice', { volume: 20 }, desk)
    updateSection('voice', { speed: 1.2 }, desk)
    updateSection('voice', { volume: 60 })
    expect([desk, shelf].map((id) => settingsFor(id).voice.volume)).toEqual([60, 60])
    // Only what was asked for: the rest of what it had of its own stays.
    expect(settingsFor(desk).voice.speed).toBe(1.2)
  })

  it('refuse a value that is not allowed, and keep what was there', () => {
    expect(() => updateSection('voice', { volume: 400 }, desk)).toThrow()
    expect(settingsFor(desk).voice.volume).toBe(defaultSettings.voice.volume)
  })

  it('go when the robot is removed', () => {
    updateSection('voice', { volume: 20 }, desk)
    removeRobot(desk)
    expect(useDb().prepare('SELECT COUNT(*) AS n FROM robot_settings').get()).toEqual({ n: 0 })
  })

  it('reach the portal beside the shared ones, without the keys', () => {
    updateSection('ai', { anthropicKey: 'sk-secret' }, desk)
    updateSection('face', { theme: 'pixel' }, shelf)
    const sent = publicSettings()
    expect(sent.robots[shelf]!.face).toMatchObject({ theme: 'pixel' })
    expect(sent.secretsSet['ai.anthropicKey']).toBe(true)
    expect(JSON.stringify(sent)).not.toContain('sk-secret')
  })

  it('answer "does any robot use this?"', () => {
    expect(anyRobot((s) => s.wake.enabled)).toBe(false)
    updateSection('wake', { enabled: true }, shelf)
    expect(anyRobot((s) => s.wake.enabled)).toBe(true)
  })

  it('name real settings only', () => {
    for (const section of robotSections) for (const key of robotKeys[section]) expect(Object.keys(defaultSettings[section]), `${section}.${key}`).toContain(key)
    expect(isRobotKey('weather', 'place')).toBe(false)
    expect(splitPatch('voice', { volume: 1, sttModel: 'tiny' })).toEqual({ own: { volume: 1 }, shared: { sttModel: 'tiny' } })
  })
})

describe('its name', () => {
  it('is the one in the portal, and changing one changes the other', () => {
    expect(settingsFor(desk).ai.robotName).toBe('Pico')
    expect(settingsFor(shelf).ai.robotName).toBe('Botje')
    updateSection('ai', { robotName: 'Momo' }, shelf)
    expect(getRobot(shelf).name).toBe('Momo')
    expect(settingsFor(shelf).ai.robotName).toBe('Momo')
    expect(robotSettings(shelf).ai).toEqual({ robotName: 'Momo' })
  })
})

describe('copying', () => {
  it('takes over what was asked for, but not its name, its mute or how it is built', () => {
    updateSection('face', { theme: 'scanner' }, desk)
    updateSection('chest', { rotate: 90, idleAnimation: 'happy' }, desk)
    updateSection('sound', { muted: true, scrollText: false }, desk)
    updateSection('voice', { volume: 11 }, desk)
    copySettings(desk, shelf, ['face', 'chest', 'sound', 'ai'])
    const s = settingsFor(shelf)
    expect(s.face.theme).toBe('scanner')
    expect(s.chest).toMatchObject({ rotate: 0, idleAnimation: 'happy' })
    expect(s.sound).toMatchObject({ muted: false, scrollText: false })
    expect(s.ai.robotName).toBe('Botje')
    expect(s.voice.volume).toBe(defaultSettings.voice.volume)
    // From here on they go their own way.
    updateSection('face', { theme: 'pixel' }, desk)
    expect(settingsFor(shelf).face.theme).toBe('scanner')
  })

  it('gives the virtual robot the look of the real one, the first time', () => {
    updateSection('face', { theme: 'scanner' }, desk)
    const { id } = ensureVirtual('0.16.0')
    expect(settingsFor(id).face.theme).toBe('scanner')
    updateSection('face', { theme: 'pixel' }, id)
    ensureVirtual('0.16.0')
    expect(settingsFor(id).face.theme).toBe('pixel')
    expect(settingsFor(desk).face.theme).toBe('scanner')
  })
})

describe('talking to one robot', () => {
  it('changes only that one', async () => {
    const before = settingsFor(shelf).voice.volume
    await respond(desk, 'set the volume to 30 percent')
    expect(settingsFor(desk).voice.volume).toBe(30)
    expect(settingsFor(shelf).voice.volume).toBe(before)
    await respond(shelf, 'mute')
    expect(settingsFor(shelf).sound.muted).toBe(true)
    expect(settingsFor(desk).sound.muted).toBe(false)
    await respond(desk, 'do not disturb')
    expect(settingsFor(desk).sound.mode).toBe('dnd')
    expect(settingsFor(shelf).sound.mode).toBe('normal')
  })

  it('from the portal, answers and acts as the robot that is picked', async () => {
    await respond(null, 'set the volume to 25 percent', { as: shelf })
    expect(settingsFor(shelf).voice.volume).toBe(25)
    expect(settingsFor(desk).voice.volume).toBe(defaultSettings.voice.volume)
  })

  it('has its own personality and voice', async () => {
    updateSection('ai', { personality: 'reginald' }, desk)
    expect((await personalityFor(desk)).id).toBe('reginald')
    expect((await personalityFor(shelf)).id).toBe(defaultSettings.ai.personality)
    const own = (await personalityFor(desk)).voice
    expect(own).toBeTruthy()
    expect((await voiceFor(desk)).voice).toBe(own)
    // Its butler's voice makes way for the one picked on the Voice page.
    updateSection('voice', { ttsVoice: 'en_US-ryan-medium', personalityVoice: false }, desk)
    expect((await voiceFor(desk)).voice).toBe('en_US-ryan-medium')
  })
})

describe('sound per robot', () => {
  it('holds an alert on the robot that must not be disturbed, and tells it on the other', async () => {
    await setSoundMode(desk, 'dnd')
    const how = await alert({ kind: 'reminder', text: 'Call mum.' })
    expect(how.sort()).toEqual(['hold', 'speak'])
    expect(commandHistory(shelf).some((c) => c.type === 'say')).toBe(true)
    expect(commandHistory(desk).some((c) => c.type === 'say')).toBe(false)
    expect(heldFor(desk).filter((n) => n.robotId === desk)).toHaveLength(1)
    // Over: it says what it kept.
    await setSoundMode(desk, 'normal')
    expect(commandHistory(desk).some((c) => c.type === 'say')).toBe(true)
  })

  it('ends a mode with a time on it for each robot by itself', async () => {
    await setSoundMode(desk, 'visual', 3600)
    updateSection('sound', { modeUntil: new Date(Date.now() - 1000).toISOString() }, desk)
    await setSoundMode(shelf, 'visual', 3600)
    await tickSound()
    expect([desk, shelf].map(soundModeFor)).toEqual(['normal', 'visual'])
  })

  it('ends one that was set for all of them', async () => {
    await setSoundMode(null, 'visual', 3600)
    expect([desk, shelf].map(soundModeFor)).toEqual(['visual', 'visual'])
    updateSection('sound', { modeUntil: new Date(Date.now() - 1000).toISOString() })
    await tickSound()
    expect([desk, shelf].map(soundModeFor)).toEqual(['normal', 'normal'])
    expect(baseSettings().sound.mode).toBe('normal')
  })
})

describe('buttons per robot', () => {
  it('do what that robot was given', () => {
    const { left } = settingsFor(desk).buttons
    updateSection('buttons', { left: { ...left, tap: { ...left.tap, do: 'joke' } } }, desk)
    const phrase = (id: string) => phraseFor(settingsFor(id).buttons.left.tap, id)
    expect(phrase(desk)).not.toBe(phrase(shelf))
  })
})

describe('coming from an older version', () => {
  const old = { faceTheme: 'pixel', shell: 'graphite', idleAnimation: 'heartbeat', clockFace: 'orbit', ttsVoice: 'en_US-ryan-medium', speaker: 3, personality: 'reginald', persona: 'Likes tea.', voiceEffects: 'nonsense' }

  it('turns a robot\'s exceptions into settings of its own', () => {
    const own = fromOverrides(old, { ai: { persona: 'Be kind.' } })
    expect(own.face).toMatchObject({ theme: 'pixel', shell: 'graphite' })
    expect(own.clock).toEqual({ face: 'orbit' })
    expect(own.voice).toEqual({ ttsVoice: 'en_US-ryan-medium', personalityVoice: false, speaker: 3 })
    expect(own.ai).toEqual({ personality: 'reginald', persona: 'Be kind.\nLikes tea.' })
    expect(own.quirks!.on).toEqual({ dressUp: false, dayChest: false })
    expect(fromOverrides(null)).toEqual({})
    expect(fromOverrides({ faceTheme: '' })).toEqual({})
  })

  it('does so when the database is updated, once', () => {
    useDb().prepare('UPDATE robots SET overrides = ? WHERE id = ?').run(JSON.stringify(old), desk)
    closeDb()
    // As 0.15 left it: without the new table, nor any that came after it.
    const db = new DatabaseSync(join(dir, 'pico-bot.db'))
    const step = migrations.findIndex((m) => typeof m === 'function')
    const later = migrations.slice(step + 1).flatMap((m) => (typeof m === 'string' ? [...m.matchAll(/CREATE TABLE (\w+)/g)].map((x) => x[1]) : []))
    db.exec(`${['robot_settings', ...later].map((t) => `DROP TABLE ${t};`).join(' ')} PRAGMA user_version = ${step}`)
    db.close()
    expect(settingsFor(desk)).toMatchObject({ face: { theme: 'pixel' }, clock: { face: 'orbit' }, ai: { personality: 'reginald', robotName: 'Pico' } })
    expect(settingsFor(shelf).face.theme).toBe(defaultSettings.face.theme)
    updateSection('face', { theme: 'soft' }, desk)
    closeDb()
    expect(settingsFor(desk).face.theme).toBe('soft')
  })

  it('puts back a backup, with each robot\'s own settings', () => {
    updateSection('voice', { volume: 15 }, desk)
    const backup = makeBackup('0.16.0')
    updateSection('voice', { volume: 90 }, desk)
    updateSection('voice', { volume: 95 }, shelf)
    restoreBackup(JSON.parse(JSON.stringify(backup)))
    expect(settingsFor(desk).voice.volume).toBe(15)
    expect(settingsFor(shelf).voice.volume).toBe(defaultSettings.voice.volume)
  })

  it('puts back a backup from before robots had their own settings', () => {
    const backup = JSON.parse(JSON.stringify(makeBackup('0.15.0')))
    delete backup.tables.robot_settings
    backup.tables.robots.find((r: { id: string }) => r.id === desk).overrides = JSON.stringify(old)
    updateSection('voice', { volume: 90 }, shelf)
    restoreBackup(backup)
    expect(settingsFor(desk).face.theme).toBe('pixel')
    expect(settingsFor(shelf).voice.volume).toBe(defaultSettings.voice.volume)
  })
})

it('keeps the shared settings free of anything that is a robot\'s own, by name', () => {
  // (Types only: what getSettings() hands out must not offer a face or a voice.)
  const shared = getSettings()
  // @ts-expect-error a theme belongs to a robot
  void shared.face.theme
  expect(shared.weather).toBeDefined()
})
