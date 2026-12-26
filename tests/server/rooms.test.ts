// Several robots together: rooms, messages for another room, one update button, and two robots chatting.
import { freshData, secretOf } from './setup'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { startFakeAi } from '../../scripts/fake-ai.mjs'
import { bantering, banterFor, banterPartner, startBanter } from '../../server/utils/banter'
import { useDb } from '../../server/utils/db'
import { FIRMWARE_VERSION } from '../../server/utils/firmware'
import { performing, showOnDone, showOnHeartbeat, stopShow } from '../../server/utils/perform'
import { respond } from '../../server/utils/respond'
import { announce, commandHistory, getRobot, pair, removeRobot, touchRobot, updateRobot } from '../../server/utils/robots'
import { announceTo, doInRoom, placesFor, robotsIn } from '../../server/utils/rooms'
import { settingsFor, updateSection } from '../../server/utils/settings'
import { startUpdate, tickWantedUpdates, updateEveryRobot, updateWanted } from '../../server/utils/updates'

// A stand-in for ffmpeg, so the music test runs where it isn't installed. It is looked for at the first song.
const bin = mkdtempSync(join(tmpdir(), 'pico-bot-bin-'))
writeFileSync(join(bin, 'ffmpeg'), '#!/bin/sh\necho "$@"\n')
chmodSync(join(bin, 'ffmpeg'), 0o755)
process.env.PATH = `${bin}${delimiter}${process.env.PATH}`

let ai: Awaited<ReturnType<typeof startFakeAi>>
beforeAll(async () => {
  ai = await startFakeAi(0, { thinkMs: 1, pieceMs: 0 })
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${ai.port}/v1`
})
afterAll(() => ai.close())
const realFetch = globalThis.fetch
vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url instanceof Request ? url.url : url).startsWith('http://127.0.0.1')) return realFetch(url, init)
  throw new Error('offline')
}))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => readdirSync('personalities'), getItem: async (key: string) => readFileSync(join('personalities', key), 'utf8') })

const study = 'pb-study'
const kitchen = 'pb-kitchen'
const lounge = 'pb-lounge'
const add = (id: string, name: string, n: number, firmware: string = FIRMWARE_VERSION) => {
  pair(id, announce({ id, secret: secretOf(n), firmware }, undefined).code!, name)
  touchRobot(id, { mode: 'idle' }, undefined)
}
const switchOff = (id: string) => useDb().prepare('UPDATE robots SET last_seen = ? WHERE id = ?').run(new Date(Date.now() - 600_000).toISOString(), id)
beforeEach(() => {
  freshData()
  add(study, 'Pico', 1)
  add(kitchen, 'Botje', 2)
  add(lounge, 'Moss', 3)
  updateRobot(study, { room: 'Study' })
  updateRobot(kitchen, { room: 'Kitchen' })
  updateRobot(lounge, { room: 'Lounge' })
})
const said = (id: string) => commandHistory(id, 50, undefined, true).filter((c) => c.type === 'say').map((c) => (c.payload as { text: string }).text)
const everyone = { kind: 'everyone' as const, id: '', name: 'everyone' }

describe('rooms', () => {
  it('are kept with the robot, tidied up, and go with it', () => {
    updateRobot(lounge, { room: '  kitchen ' })
    expect(getRobot(lounge).room).toBe('Kitchen')
    expect(robotsIn([{ kind: 'room', id: 'Kitchen', name: 'Kitchen' }]).map((r) => r.id).sort()).toEqual([kitchen, lounge])
    expect(placesFor(study)).toEqual({ rooms: ['Kitchen', 'Study'], robots: [{ id: kitchen, name: 'Botje' }, { id: lounge, name: 'Moss' }] })
    updateRobot(lounge, { room: null })
    expect(getRobot(lounge).room).toBeNull()
    // Renaming leaves the room alone.
    updateRobot(kitchen, { name: 'Chef' })
    expect(getRobot(kitchen)).toMatchObject({ name: 'Chef', room: 'Kitchen' })
    removeRobot(kitchen)
    expect(placesFor(study).rooms).toEqual(['Study'])
  })

  it('mutes and dims a room by voice, and only that room', async () => {
    updateSection('face', { brightness: 72 }, kitchen)
    const r = await respond(study, 'Mute the kitchen')
    expect(r).toMatchObject({ command: 'room_do' })
    expect(r.say).toMatch(/The kitchen: muted\./)
    expect([study, kitchen, lounge].map((id) => settingsFor(id).sound.muted)).toEqual([false, true, false])
    await respond(study, 'Undo that')
    expect(settingsFor(kitchen).sound.muted).toBe(false)

    await respond(study, 'Dim the kitchen')
    expect(settingsFor(kitchen).face.brightness).toBe(15)
    await respond(study, 'Dim the kitchen')
    await respond(study, 'Brighten the kitchen')
    // Back to exactly what it was, not to some default.
    expect(settingsFor(kitchen).face.brightness).toBe(72)
    expect(settingsFor(study).face.brightness).not.toBe(15)

    await respond(study, 'Set the volume in the lounge to forty')
    expect(settingsFor(lounge).voice.volume).toBe(40)
  })

  it('says so when nobody is there', async () => {
    expect((await respond(study, 'Mute the garage')).say).toMatch(/don't know a robot in the garage/i)
    switchOff(kitchen)
    expect((await respond(study, 'Put the kitchen to sleep')).say).toMatch(/switched off|Nobody is switched on/)
    // A setting is kept, and counts when it is back.
    await respond(study, 'Mute the kitchen')
    expect(settingsFor(kitchen).sound.muted).toBe(true)
  })

  it('plays the same radio station in every room', async () => {
    updateSection('music', { source: 'radio', stations: [{ name: 'One', url: 'http://a.test/1' }, { name: 'Two', url: 'http://a.test/2' }, { name: 'Three', url: 'http://a.test/3' }] })
    for (const id of [study, kitchen, lounge]) announce({ id, secret: secretOf([study, kitchen, lounge].indexOf(id) + 1), firmware: FIRMWARE_VERSION, capabilities: { audio: 'i2s' } }, undefined)
    const done = await doInRoom(robotsIn([everyone]), 'play', {}, study)
    expect(done.robots).toHaveLength(3)
    const path = (id: string) => commandHistory(id).filter((c) => c.type === 'music').map((c) => (c.payload as { path: string }).path)
    expect(path(kitchen)).toHaveLength(1)
    expect(path(kitchen)).toEqual(path(lounge))
    // The robot that was asked still has its answer to give: its music comes after.
    expect(path(study)).toEqual([])
    expect(done.later.some((c) => c.type === 'music')).toBe(true)
  })

  it('learns its room from being told', async () => {
    updateRobot(study, { room: null })
    expect((await respond(study, 'Which room are you in?')).say).toMatch(/Nobody told me yet/)
    await respond(study, 'You are in the bedroom now')
    expect(getRobot(study).room).toBe('Bedroom')
    expect((await respond(study, 'Which room are you in?')).say).toMatch(/the bedroom/)
  })
})

describe('a message for another room', () => {
  it('is said there, with where it came from, and not by the one that was asked', async () => {
    const r = await respond(study, 'Tell the kitchen that dinner is ready')
    expect(r).toMatchObject({ command: 'announce' })
    expect(r.say).toMatch(/kitchen/i)
    await vi.waitFor(() => expect(said(kitchen)).toHaveLength(1))
    expect(said(kitchen)[0]).toMatch(/from the study\. Dinner is ready\.$/)
    expect(said(lounge)).toEqual([])
    expect(said(study)).toEqual([])
  })

  it('goes to each robot the way its own sound settings have it', async () => {
    updateSection('sound', { muted: true }, kitchen)
    updateSection('sound', { mode: 'dnd' }, lounge)
    const { told, done } = announceTo(robotsIn([everyone]), 'We are leaving.')
    await done
    expect(Object.fromEntries(told.map((t) => [t.id, t.how]))).toEqual({ [study]: 'said', [kitchen]: 'shown', [lounge]: 'held' })
    expect(said(study)).toEqual(['We are leaving.'])
    expect(said(kitchen)).toEqual([])
    expect(commandHistory(kitchen).some((c) => c.type === 'matrix')).toBe(true)
    expect(commandHistory(lounge).some((c) => c.type === 'say' || c.type === 'matrix')).toBe(false)
  })

  it('has an answer for every way it can go wrong', async () => {
    expect((await respond(study, 'Tell the garage that dinner is ready')).say).toMatch(/don't know a robot in the garage/i)
    switchOff(kitchen)
    expect((await respond(study, 'Tell the kitchen that dinner is ready')).say).toMatch(/hears it when it's back/)
    updateSection('sound', { mode: 'dnd' }, lounge)
    expect((await respond(study, 'Tell the lounge that dinner is ready')).say).toMatch(/do not disturb/)
    removeRobot(kitchen)
    removeRobot(lounge)
    expect((await respond(study, 'Tell everyone that dinner is ready')).say).toMatch(/only robot/)
  })

  it('is not for visitors during a demo', async () => {
    updateSection('demo', { on: true, until: '' })
    const r = await respond(study, 'Tell the kitchen that dinner is ready')
    expect(r.chest).toBe('mute')
    await respond(study, 'Mute the kitchen')
    expect(said(kitchen)).toEqual([])
    expect(settingsFor(kitchen).sound.muted).toBe(false)
  })
})

describe('updating every robot', () => {
  it('starts the ones that are on, remembers the ones that are off, and leaves the rest', () => {
    freshData()
    add('pb-new', 'New', 1)
    add('pb-behind', 'Behind', 2, '0.16.0')
    add('pb-off', 'Off', 3, '0.16.0')
    add('pb-old', 'Old', 4, '0.7.0')
    switchOff('pb-off')
    const how = () => Object.fromEntries(updateEveryRobot().robots.map((r) => [r.id, r.how]))
    expect(how()).toEqual({ 'pb-new': 'current', 'pb-behind': 'started', 'pb-off': 'waiting', 'pb-old': 'cable' })
    // Pressed twice: nothing starts over.
    expect(how()['pb-behind']).toBe('running')
    expect(commandHistory('pb-behind').filter((c) => c.type === 'update')).toHaveLength(1)

    tickWantedUpdates(() => false)
    expect(commandHistory('pb-off').filter((c) => c.type === 'update')).toHaveLength(0)
    touchRobot('pb-off', { mode: 'speaking' }, undefined)
    tickWantedUpdates(() => false)
    expect(commandHistory('pb-off').filter((c) => c.type === 'update')).toHaveLength(0)
    touchRobot('pb-off', { mode: 'idle' }, undefined)
    tickWantedUpdates(() => false)
    expect(commandHistory('pb-off').filter((c) => c.type === 'update')).toHaveLength(1)
    expect(updateWanted('pb-off')).toBe(false)
    tickWantedUpdates(() => false)
    expect(commandHistory('pb-off').filter((c) => c.type === 'update')).toHaveLength(1)
  })
})

describe('two robots chatting', () => {
  /** Plays the part of both robots: each checks in, says what it is handed and reports it done. */
  async function perform(a: string, b: string, lines = 40): Promise<[string, string][]> {
    const heard: [string, string][] = []
    const seen = new Set<number>()
    for (let i = 0; i < lines && bantering(a); i++) {
      for (const id of [a, b]) {
        await showOnHeartbeat(id, 'idle')
        for (const c of commandHistory(id, 50).reverse()) {
          if (c.type !== 'say' || seen.has(c.id)) continue
          seen.add(c.id)
          heard.push([id, (c.payload as { text: string }).text])
          showOnDone(id, c.id, true)
        }
      }
      await new Promise((r) => setTimeout(r, 1))
    }
    return heard
  }

  it('takes turns until the script is done, without an AI', async () => {
    startBanter(study, kitchen)
    expect(performing(study) && performing(kitchen)).toBe(true)
    const heard = await perform(study, kitchen, 400)
    expect(heard.length).toBeGreaterThanOrEqual(5)
    expect(heard[0]![0]).toBe(study)
    heard.forEach(([who], i) => i && expect(who).not.toBe(heard[i - 1]![0]))
    expect(heard.map(([, text]) => text).join(' ')).not.toMatch(/[{}[\]]/)
    expect(bantering(study) || bantering(kitchen)).toBe(false)
    // The one that listens looks like it.
    expect(commandHistory(kitchen, 50, undefined, true).some((c) => c.type === 'expression' && (c.payload as { name: string }).name === 'listening')).toBe(true)
  })

  it('has the AI write one about what was asked, and starts it by voice', async () => {
    updateSection('ai', { provider: 'openai', openaiKey: 'sk-test' })
    const r = await respond(study, 'Talk to Moss about cheese')
    expect(r).toMatchObject({ command: 'banter', listen: false })
    startBanter(study, lounge, { topic: 'cheese' })
    const heard = await perform(study, lounge, 400)
    expect(heard).toHaveLength(5)
    expect(heard[0]![1]).toMatch(/about cheese\?$/)
    // What would wake a robot is not said to it.
    expect(heard[0]![1]).not.toMatch(/^hey/i)
  })

  it('ends for both when either is stopped, and takes back a line nobody picked up', async () => {
    startBanter(study, kitchen)
    for (let i = 0; i < 100 && !said(study).length; i++) {
      await showOnHeartbeat(study, 'idle')
      await new Promise((r) => setTimeout(r, 1))
    }
    expect(banterFor(kitchen)).toMatchObject({ with: study, line: 1 })
    expect(stopShow(kitchen)).toBe(true)
    expect(bantering(study)).toBe(false)
    expect(commandHistory(study).find((c) => c.type === 'say')?.status).toBe('expired')
  })

  it('ends when one of them starts on an update, which can\'t join in until it is back', () => {
    startBanter(study, kitchen)
    startUpdate(getRobot(kitchen))
    expect(bantering(study) || bantering(kitchen)).toBe(false)
    expect(banterPartner(study).robot?.id).toBe(lounge)
  })

  it('gives up when a robot goes away', async () => {
    startBanter(study, kitchen)
    vi.useFakeTimers({ now: Date.now() + 60_000 })
    expect(bantering(study)).toBe(false)
    vi.useRealTimers()
  })

  it('picks a partner that can, and says why when there is none', async () => {
    updateSection('sound', { muted: true }, kitchen)
    expect(banterPartner(study).robot?.id).toBe(lounge)
    expect(banterPartner(study, [{ kind: 'robot', id: kitchen, name: 'Botje' }])).toMatchObject({ robot: null, why: 'muted' })
    switchOff(lounge)
    switchOff(kitchen)
    expect((await respond(study, 'Talk to each other')).say).toMatch(/no other robot switched on/)
  })
})
