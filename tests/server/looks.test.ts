import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { findLook, lastChange, lookOf, wears } from '../../shared/looks'
import type { LookPlan } from '../../shared/looks'
import { PICTURE_BYTES } from '../../shared/picture'
import { makeBackup, restoreBackup } from '../../server/utils/backup'
import { listChanges, undoChange } from '../../server/utils/changes'
import { startDemo, stopDemo } from '../../server/utils/demo'
import { listLooks, nextLook, removeLook, renameLook, saveLook, tickLooks, wearLook } from '../../server/utils/looks'
import { findPicture, listPictures, pictureBytes, removePicture, renamePicture, savePicture } from '../../server/utils/pictures'
import { replyToRobot } from '../../server/utils/respond'
import { announce, commandHistory, pair, touchRobot } from '../../server/utils/robots'
import { robotConfig, settingsFor, updateSection } from '../../server/utils/settings'
import { deliverSong, songCommand, songOn } from '../../server/utils/songs'

vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

const robots = ['pb-one', 'pb-two'] as const
const theme = (id: string) => settingsFor(id).face.theme

beforeEach(() => {
  vi.useRealTimers()
  freshData()
  robots.forEach((id, i) => {
    pair(id, announce({ id, secret: secretOf(i + 1), capabilities: { show: true, ...(id === 'pb-one' ? { panels: 1 } : {}) } }, undefined).code!)
    touchRobot(id, { mode: 'idle' }, undefined)
  })
  updateSection('ai', { provider: 'none' })
  updateSection('clock', { timeZone: 'UTC' })
})

/** Two looks, made the way a person does: set the robot up, keep it, set it up differently, keep that. */
function twoLooks() {
  updateSection('face', { theme: 'pixel', eyeColor: '#00ff00', eyeSize: 80 }, 'pb-one')
  updateSection('chest', { idleAnimation: 'sparkle', rotate: 90 }, 'pb-one')
  updateSection('clock', { face: 'flip', hour24: false }, 'pb-one')
  const work = saveLook('pb-one', 'Work')
  updateSection('face', { theme: 'soft', eyeColor: '#ffaa00', eyeSize: 110 }, 'pb-one')
  updateSection('chest', { idleAnimation: 'heartbeat' }, 'pb-one')
  updateSection('clock', { face: 'classic' }, 'pb-one')
  const evening = saveLook('pb-one', 'Evening')
  return { work, evening }
}

describe('whole looks', () => {
  it('keep face, chest and clock together, and put them back in one go', () => {
    const { work, evening } = twoLooks()
    expect(listLooks().map((l) => l.name)).toEqual(['Work', 'Evening'])
    expect(wears(settingsFor('pb-one'), evening)).toBe(true)
    const before = robotConfig(settingsFor('pb-one')).version
    wearLook(work, 'pb-one')
    const now = settingsFor('pb-one')
    expect(now.face).toMatchObject({ theme: 'pixel', eyeColor: '#00ff00', eyeSize: 80 })
    expect(now.chest.idleAnimation).toBe('sparkle')
    expect(now.clock.face).toBe('flip')
    expect(wears(now, work)).toBe(true)
    expect(wears(now, evening)).toBe(false)
    // The robot is told (its settings have another version).
    expect(robotConfig(now).version).not.toBe(before)
    // The other robot keeps its own.
    expect(theme('pb-two')).toBe('classic')
  })

  it('leave alone how another robot is built and how it behaves', () => {
    const { work } = twoLooks()
    updateSection('chest', { driver: 'ws2812', rotate: 180 }, 'pb-two')
    updateSection('face', { sleepAfterMinutes: 5, shell: 'mint' }, 'pb-two')
    wearLook(work, 'pb-two')
    expect(theme('pb-two')).toBe('pixel')
    expect(settingsFor('pb-two').chest).toMatchObject({ driver: 'ws2812', rotate: 180, idleAnimation: 'sparkle' })
    expect(settingsFor('pb-two').face).toMatchObject({ sleepAfterMinutes: 5, shell: 'mint' })
    expect(settingsFor('pb-two').clock.hour24).toBe(true)
  })

  it('from another version: what is not known any more stays as it was', () => {
    const { work } = twoLooks()
    const odd = structuredClone(work) as unknown as { face: Record<string, unknown> }
    odd.face.theme = 'toon'
    odd.face.somethingNew = true
    wearLook(odd as unknown as typeof work, 'pb-two')
    expect(theme('pb-two')).toBe('classic')
    expect(settingsFor('pb-two').face.eyeColor).toBe('#00ff00')
  })

  it('have names of their own, can be changed, and come back with a backup', () => {
    const { work } = twoLooks()
    expect(() => saveLook('pb-one', 'evening')).toThrow(/already/)
    renameLook(work.id, 'Office')
    expect(listLooks()[0]!.name).toBe('Office')
    saveLook('pb-one', 'Office', work.id)
    expect(listLooks()[0]!.face.theme).toBe('soft')
    const backup = JSON.parse(JSON.stringify(makeBackup('0.18.0')))
    removeLook(work.id)
    expect(listLooks()).toHaveLength(1)
    restoreBackup(backup)
    expect(listLooks().map((l) => l.name)).toEqual(['Office', 'Evening'])
  })

  it('are found by what people call them', () => {
    const looks = [{ name: 'Work' }, { name: 'Friday evening' }, { name: 'Sunday evening' }, { name: 'Café' }]
    expect(findLook(looks, 'work')?.name).toBe('Work')
    expect(findLook(looks, 'my work')?.name).toBe('Work')
    expect(findLook(looks, 'friday')?.name).toBe('Friday evening')
    expect(findLook(looks, 'evening')).toBeNull()
    expect(findLook(looks, 'cafe')?.name).toBe('Café')
  })

  it('change when asked, by name or one after the other', async () => {
    const none = await replyToRobot('pb-one', 'switch to your evening look')
    expect(none.command).toBe('look_wear')
    twoLooks()
    await replyToRobot('pb-one', 'switch to your work look')
    expect(theme('pb-one')).toBe('pixel')
    expect(nextLook('pb-one')?.name).toBe('Evening')
    await replyToRobot('pb-one', 'change your look')
    expect(theme('pb-one')).toBe('soft')
    const odd = await replyToRobot('pb-one', 'put on the party look')
    expect(odd.say).toContain('Work and Evening')
    expect(theme('pb-one')).toBe('soft')
  })
})

describe('looks that change by themselves', () => {
  const at = (iso: string) => vi.setSystemTime(new Date(iso))
  const wall = (iso: string) => new Date(`${iso}`)

  it('know which change came last', () => {
    const plan: LookPlan = [{ at: '08:00', days: 'weekdays', look: 'aaaaaaaa' }, { at: '18:00', days: 'every', look: 'bbbbbbbb' }]
    // Saturday 26 December 2026.
    expect(lastChange(plan, wall('2026-12-26T09:00:00'))).toEqual({ slot: '2026-12-25 18:00', look: 'bbbbbbbb' })
    expect(lastChange(plan, wall('2026-12-26T18:00:00'))).toEqual({ slot: '2026-12-26 18:00', look: 'bbbbbbbb' })
    expect(lastChange(plan, wall('2026-12-28T08:00:00'))?.look).toBe('aaaaaaaa')
    expect(lastChange([{ at: '08:00', days: 'weekend', look: 'aaaaaaaa' }], wall('2026-12-25T07:00:00'))?.slot).toBe('2026-12-20 08:00')
    expect(lastChange([], wall('2026-12-26T09:00:00'))).toBeNull()
  })

  it('change at their time, once, and leave what you do by hand alone', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    at('2026-12-28T10:00:00Z')
    const { work, evening } = twoLooks()
    wearLook(work, 'pb-one')
    updateSection('looks', { plan: [{ at: '08:00', days: 'every', look: work.id }, { at: '18:00', days: 'every', look: evening.id }] }, 'pb-one')
    // A plan written now does nothing until its next time.
    updateSection('face', { eyeSize: 95 }, 'pb-one')
    tickLooks()
    expect(settingsFor('pb-one').face.eyeSize).toBe(95)
    at('2026-12-28T17:59:55Z')
    tickLooks()
    expect(theme('pb-one')).toBe('pixel')
    at('2026-12-28T18:00:03Z')
    tickLooks()
    expect(theme('pb-one')).toBe('soft')
    expect(theme('pb-two')).toBe('classic')
    // What happens every evening isn't a line in the list of changes; what you put on yourself is one.
    expect(listChanges().filter((c) => c.what?.includes('look')).map((c) => c.what)).toEqual(['Changed to the look “Work”'])
    updateSection('face', { theme: 'classic' }, 'pb-one')
    at('2026-12-28T22:00:00Z')
    tickLooks()
    expect(theme('pb-one')).toBe('classic')
    // The server was off all morning: it is still put right when it comes back.
    at('2026-12-29T11:30:00Z')
    tickLooks()
    expect(theme('pb-one')).toBe('pixel')
  })

  it('are undone in one go', () => {
    const { work } = twoLooks()
    wearLook(work, 'pb-one')
    expect([theme('pb-one'), settingsFor('pb-one').clock.face]).toEqual(['pixel', 'flip'])
    undoChange(listChanges()[0]!.id)
    expect([theme('pb-one'), settingsFor('pb-one').clock.face]).toEqual(['soft', 'classic'])
  })

  it('wait until a demo is over', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    at('2026-12-28T17:00:00Z')
    const { work, evening } = twoLooks()
    wearLook(work, 'pb-one')
    updateSection('looks', { plan: [{ at: '18:00', days: 'every', look: evening.id }] }, 'pb-one')
    tickLooks()
    startDemo()
    at('2026-12-28T18:05:00Z')
    tickLooks()
    expect(theme('pb-one')).toBe('pixel')
    stopDemo()
    tickLooks()
    expect(theme('pb-one')).toBe('soft')
  })
})

describe('pictures', () => {
  const picture = (fill: number) => new Uint8Array(PICTURE_BYTES).fill(fill)

  it('are kept once each, by name, and are in a backup', () => {
    const logo = savePicture(picture(1), '  Our   logo ')
    expect(logo.name).toBe('Our logo')
    const beach = savePicture(picture(2), '')
    expect(beach.name).toBe('Picture')
    renamePicture(beach.id, 'The beach')
    savePicture(picture(1), 'Our logo')
    expect(listPictures()).toHaveLength(2)
    expect([...pictureBytes(logo.id)!.subarray(0, 3)]).toEqual([1, 1, 1])
    expect(() => savePicture(new Uint8Array(100), 'small')).toThrow()
    expect(pictureBytes('../../etc')).toBeNull()
    expect(findPicture('beach')?.id).toBe(beach.id)
    expect(findPicture('logo')?.id).toBe(logo.id)
    expect(findPicture('elephant')).toBeNull()
    updateSection('demo', { picture: logo.id })
    expect(findPicture('')?.id).toBe(logo.id)
    const backup = JSON.parse(JSON.stringify(makeBackup('0.18.0')))
    removePicture(logo.id)
    expect(settingsFor(null).demo.picture).toBe('')
    expect(pictureBytes(logo.id)).toBeNull()
    restoreBackup(backup)
    expect(pictureBytes(logo.id)!.length).toBe(PICTURE_BYTES)
  })

  it('come up when asked for, and go again', async () => {
    const sent = () => commandHistory('pb-one', 50, undefined, true).filter((c) => c.type === 'picture').map((c) => c.payload as { on: boolean; picture?: string; seconds?: number })
    expect((await replyToRobot('pb-one', 'show the logo')).command).toBe('picture_show')
    expect(sent()).toHaveLength(0)
    const logo = savePicture(picture(3), 'Acme')
    await replyToRobot('pb-one', 'show us the logo')
    await vi.waitFor(() => expect(sent()).toHaveLength(1), { timeout: 9000 })
    expect(sent()[0]).toMatchObject({ on: true, picture: logo.id, seconds: 30 })
    await replyToRobot('pb-one', 'keep the logo on your face')
    await vi.waitFor(() => expect(sent()).toHaveLength(2), { timeout: 9000 })
    expect(sent().filter((c) => c.on && !c.seconds)).toHaveLength(1)
    await replyToRobot('pb-one', 'take the logo away')
    await vi.waitFor(() => expect(sent().some((c) => !c.on)).toBe(true), { timeout: 9000 })
    // A robot that cannot show one says so instead.
    expect((await replyToRobot('pb-two', 'show the logo')).say).toContain('update')
  }, 30_000)
})

describe('a song on its way to the robot', () => {
  it('is as far along as it really is by the time it is delivered', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-28T10:00:00Z'))
    const command = songCommand({ title: 'Sultans of Swing', artist: 'Dire Straits', duration: 348, at: 30.4 }, 'while', { ambient: true })
    vi.setSystemTime(new Date('2026-12-28T10:00:04Z'))
    const out = deliverSong('pb-one', command)
    expect(out).toMatchObject({ type: 'playing', on: true, at: 34, duration: 348, title: ['SULTANS OF SWING'] })
    expect(out).not.toHaveProperty('sent')
    expect(Date.now() - songOn('pb-one')!.began).toBe(34_000)
    deliverSong('pb-one', { type: 'playing', on: false })
    expect(songOn('pb-one')).toBeUndefined()
    expect(songCommand({ title: 'x' }, 'moment')).toMatchObject({ seconds: 15 })
  })
})

it('a look says nothing about the time zone, the body or the matrix', () => {
  const look = lookOf(settingsFor('pb-one'))
  expect(Object.keys(look.clock)).not.toContain('timeZone')
  expect(Object.keys(look.face)).not.toContain('shell')
  expect(Object.keys(look.chest)).not.toContain('driver')
})
