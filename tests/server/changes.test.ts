import { freshData, secretOf, statusOf } from './setup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { changeWords, labelledSettings, sectionPages, settingLabel, settingValue } from '../../shared/changes'
import { defaultSettings, settingsSections } from '../../shared/settings'
import { makeBackup, restoreBackup } from '../../server/utils/backup'
import { listChanges, undoChange } from '../../server/utils/changes'
import { announce, getRobot, pair, removeRobot } from '../../server/utils/robots'
import { baseSettings, settingsFor, updateSection } from '../../server/utils/settings'

const add = (id: string, name: string, n: number) => pair(id, announce({ id, secret: secretOf(n) }, undefined).code!, name)
beforeEach(() => {
  vi.useRealTimers()
  freshData()
  add('pb-a', 'Pico', 1)
  add('pb-b', 'Bolt', 2)
})

describe('going back to earlier settings', () => {
  it('notes what one save changed, for whom, and puts exactly that back', () => {
    updateSection('face', { ...defaultSettings.face, theme: 'anime' }, 'pb-a')
    updateSection('voice', { speed: 1.4 }, 'pb-b')
    const [voice, face] = listChanges()
    // The page saved all of the face; only the one value that is different is in the list.
    expect(face!.entries).toEqual([{ robotId: 'pb-a', section: 'face', key: 'theme', after: 'anime', followed: { before: defaultSettings.face.theme } }])
    expect(voice!.entries[0]).toMatchObject({ robotId: 'pb-b', key: 'speed', after: 1.4 })
    undoChange(face!.id)
    expect(settingsFor('pb-a').face.theme).toBe(defaultSettings.face.theme)
    expect(settingsFor('pb-b').voice.speed).toBe(1.4)
    // Following the shared value again, not stuck on what it happened to be.
    updateSection('face', { theme: 'pixel' })
    expect(settingsFor('pb-a').face.theme).toBe('pixel')
  })

  it('can undo the undo, and an older change after a newer one', () => {
    updateSection('ai', { persona: 'one' }, 'pb-a')
    updateSection('clock', { timeZone: 'Africa/Johannesburg' })
    const first = listChanges().find((c) => c.entries[0]!.key === 'persona')!
    undoChange(first.id)
    expect(settingsFor('pb-a').ai.persona).toBe(defaultSettings.ai.persona)
    const [undo, , was] = listChanges()
    expect([undo!.undoOf, was!.undone, was!.canUndo]).toEqual([first.id, true, false])
    expect(statusOf(() => undoChange(first.id))).toBe(409)
    undoChange(undo!.id)
    expect(settingsFor('pb-a').ai.persona).toBe('one')
    expect(listChanges().find((c) => c.id === first.id)!.canUndo).toBe(true)
    expect(baseSettings().clock.timeZone).toBe('Africa/Johannesburg')
  })

  it('says when a value was changed again since', () => {
    updateSection('voice', { speed: 1.2 }, 'pb-a')
    updateSection('ai', { persona: 'x' }, 'pb-a')
    updateSection('voice', { speed: 1.5 }, 'pb-a')
    const speeds = listChanges().filter((c) => c.entries[0]!.key === 'speed')
    expect(speeds.map((c) => c.since)).toEqual([false, true])
  })

  it('gives every robot its own value back after a change for all of them', () => {
    updateSection('face', { theme: 'anime' }, 'pb-a')
    updateSection('face', { theme: 'pixel' })
    expect(settingsFor('pb-a').face.theme).toBe('pixel')
    undoChange(listChanges()[0]!.id)
    expect(settingsFor('pb-a').face.theme).toBe('anime')
    expect(settingsFor('pb-b').face.theme).toBe(defaultSettings.face.theme)
  })

  it('takes a slider that saves as it moves as one change, and one moved back as none', () => {
    for (const speed of [1.1, 1.2, 1.3]) updateSection('voice', { speed }, 'pb-a')
    expect(listChanges()).toHaveLength(1)
    updateSection('voice', { speed: 1.31 }, 'pb-a')
    undoChange(listChanges()[0]!.id)
    expect(settingsFor('pb-a').voice.speed).toBe(defaultSettings.voice.speed)
    freshData()
    updateSection('weather', { units: 'imperial' })
    updateSection('weather', { units: 'metric' })
    expect(listChanges()).toHaveLength(0)
  })

  it('leaves out volume, mute and brightness', () => {
    updateSection('voice', { volume: 12 }, 'pb-a')
    updateSection('sound', { muted: true, mode: 'dnd' }, 'pb-a')
    updateSection('face', { brightness: 20 }, 'pb-a')
    expect(listChanges()).toHaveLength(0)
  })

  it('never keeps an old key', () => {
    updateSection('ai', { anthropicKey: 'sk-ant-very-secret' })
    updateSection('ai', { anthropicKey: null })
    const list = listChanges()
    expect(JSON.stringify(list)).not.toContain('very-secret')
    expect(list[0]!.canUndo).toBe(false)
    expect(statusOf(() => undoChange(list[0]!.id))).toBe(409)
  })

  it('puts a name back, and copes with a robot that is gone', () => {
    updateSection('ai', { robotName: 'Zed' }, 'pb-a')
    expect(getRobot('pb-a').name).toBe('Zed')
    undoChange(listChanges()[0]!.id)
    expect(getRobot('pb-a').name).toBe('Pico')
    updateSection('voice', { speed: 1.4 }, 'pb-b')
    const { id } = listChanges()[0]!
    removeRobot('pb-b')
    expect(listChanges()[0]!.canUndo).toBe(false)
    expect(statusOf(() => undoChange(id))).toBe(409)
    expect(statusOf(() => undoChange(9999))).toBe(404)
  })

  it('counts a backup that was put back as one change', () => {
    const backup = makeBackup('test')
    updateSection('face', { theme: 'anime' }, 'pb-a')
    updateSection('weather', { units: 'imperial' })
    restoreBackup(JSON.parse(JSON.stringify(backup)))
    const last = listChanges()[0]!
    expect(last.what).toMatch(/backup/)
    undoChange(last.id)
    expect(settingsFor('pb-a').face.theme).toBe('anime')
    expect(baseSettings().weather.units).toBe('imperial')
  })
})

describe('the words for a setting', () => {
  it('are given to settings that exist, on pages that exist', () => {
    for (const s of settingsSections) expect(sectionPages[s], s).toBeTruthy()
    for (const name of labelledSettings) {
      const [section, key] = name.split('.') as [keyof typeof defaultSettings, string]
      expect(key in defaultSettings[section], name).toBe(true)
    }
    expect(settingLabel('wake', 'enabled')).toBe('Switched on')
    expect(settingLabel('sound', 'alarmTune')).toBe('Alarm tune')
  })
  it('show a value in a few words, or not at all', () => {
    expect(changeWords({ robotId: null, section: 'x', key: 'y', before: true, after: false })).toEqual({ from: 'on', to: 'off' })
    expect(changeWords({ robotId: 'a', section: 'x', key: 'y', after: 1.23456 })).toEqual({ from: 'the shared one', to: '1.235' })
    expect(changeWords({ robotId: null, section: 'x', key: 'y', before: { a: 1 }, after: { a: 2 } })).toBeNull()
    expect(settingValue([{}, {}])).toBe('2 items')
    expect(settingValue('x'.repeat(200))!.length).toBeLessThan(60)
  })
})
