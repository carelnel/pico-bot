// Home Assistant, from pasting a token to "turn on the kitchen light": against a stand-in for it.
import { freshData, secretOf } from './setup'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startFakeAi } from '../../scripts/fake-ai.mjs'
import type { GuestLink } from '../../shared/guests'
import { makeBackup, restoreBackup } from '../../server/utils/backup'
import { listChanges } from '../../server/utils/changes'
import { startDemo, stopDemo } from '../../server/utils/demo'
import { asGuest } from '../../server/utils/guests'
import { connectHome, disconnectHome, homeAddress, homeCopy, homeForPrompt, homeOverview, refreshHome } from '../../server/utils/home'
import { previewReply, replyToRobot } from '../../server/utils/respond'
import { announce, pair, touchRobot, updateRobot } from '../../server/utils/robots'
import { getSettings, updateSection } from '../../server/utils/settings'
import type { FakeHome } from './fake-home'
import { fakeHome } from './fake-home'

;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => readdirSync('personalities'), getItem: async (key: string) => readFileSync(join('personalities', key), 'utf8') })

let house: FakeHome
const say = async (text: string) => (await replyToRobot('pb-one', text)).say
const guest = (more: Partial<GuestLink> = {}): GuestLink => ({ id: 'g', name: 'Office', robots: [], day: false, own: false, until: '', createdAt: '', lastUsed: null, ...more })

beforeEach(async () => {
  freshData()
  house = await fakeHome()
  pair('pb-one', announce({ id: 'pb-one', secret: secretOf(1), capabilities: {} }, undefined).code!)
  touchRobot('pb-one', { mode: 'idle' }, undefined)
  updateSection('ai', { provider: 'none' })
  await connectHome(house.url, house.token)
})
afterEach(() => {
  stopDemo()
  vi.useRealTimers()
  house.close()
})

describe('connecting', () => {
  it('takes an address the way people type it', () => {
    expect(homeAddress('192.168.1.50')).toBe('http://192.168.1.50:8123')
    expect(homeAddress(' homeassistant.local:8123/lovelace/0 ')).toBe('http://homeassistant.local:8123')
    expect(homeAddress('https://ha.example.com')).toBe('https://ha.example.com')
    expect(homeAddress('http://ha.example.com:80/')).toBe('http://ha.example.com')
    for (const wrong of ['', 'ftp://x', 'http://me:pass@house', 'not an address']) expect(homeAddress(wrong), wrong).toBeNull()
  })
  it('finds devices, rooms and other names, and never tells the token', () => {
    const o = homeOverview()
    expect(o).toMatchObject({ connected: true, name: 'Test house', version: '2026.12.3', trouble: null })
    expect(o.devices.find((d) => d.id === 'switch.coffee')).toMatchObject({ name: 'Coffee machine', kind: 'switch', room: 'Kitchen', on: true })
    expect(o.devices.find((d) => d.id === 'light.reading')!.aliases).toEqual(['Grandma\'s lamp'])
    expect(o.devices.filter((d) => d.careful).map((d) => [d.id, d.on])).toEqual(expect.arrayContaining([['lock.front', false], ['cover.garage', false], ['switch.gate', false], ['alarm_control_panel.house', false]]))
    expect(JSON.stringify(o)).not.toContain(house.token)
  })
  it('keeps what works when something wrong is typed', async () => {
    await expect(connectHome(house.url, 'wrong')).rejects.toThrow(/doesn't accept that token/)
    await expect(connectHome('http://127.0.0.1:1', 'x')).rejects.toThrow(/didn't answer/)
    await expect(connectHome('', 'x')).rejects.toThrow(/Type the address/)
    expect(getSettings().home).toMatchObject({ url: house.url, token: house.token })
  })
  it('sends the saved token to no other address', async () => {
    const other = await fakeHome()
    await expect(connectHome(other.url, '')).rejects.toThrow(/Paste the access token/)
    expect(other.tokens).toEqual([])
    await connectHome(house.url, '')
    other.close()
  })
  it('leaves nothing behind when disconnected, and nothing in the list of changes or the copy in a backup', async () => {
    expect(JSON.stringify(listChanges())).not.toContain(house.token)
    expect(JSON.stringify(makeBackup('0.0.0').tables.kv)).not.toContain('Kitchen counter')
    disconnectHome()
    expect(getSettings().home).toMatchObject({ url: '', token: '' })
    expect(homeCopy()).toBeNull()
    expect(await say('Turn on the kitchen counter light')).not.toMatch(/on\.$/)
    expect(house.calls).toEqual([])
  })
  it('comes back with a backup', async () => {
    const backup = makeBackup('0.0.0')
    disconnectHome()
    restoreBackup(backup)
    await refreshHome()
    expect(await say('Turn on the coffee machine')).toMatch(/coffee machine is on/)
  })
})

describe('switching', () => {
  it('takes every light in the kitchen, or the one that was named', async () => {
    expect(await say('Turn on the kitchen light')).toMatch(/kitchen lights are on/i)
    expect(house.calls).toEqual([{ service: 'light.turn_on', body: { entity_id: expect.arrayContaining(['light.kitchen_counter', 'light.kitchen_ceiling']) } }])
    house.calls.length = 0
    expect(await say('Turn off the kitchen counter light')).toMatch(/kitchen counter is off/i)
    expect(house.calls).toEqual([{ service: 'light.turn_off', body: { entity_id: ['light.kitchen_counter'] } }])
  })
  it('dims, colours and follows up', async () => {
    await say('Dim the kitchen counter light to 30 percent')
    await say('Make it blue')
    await say('Turn it off')
    expect(house.calls.map((c) => [c.service, c.body.brightness_pct ?? c.body.color_name])).toEqual([['light.turn_on', 30], ['light.turn_on', 'blue'], ['light.turn_off', undefined]])
    expect(house.calls.every((c) => String(c.body.entity_id) === 'light.kitchen_counter')).toBe(true)
  })
  it('says so when a lamp can\'t', async () => {
    expect(await say('Make the reading light blue')).toBe('The reading light can\'t change colour.')
    expect(house.calls).toEqual([])
  })
  it('asks which one, listens, and takes the answer', async () => {
    house.states.push({ entity_id: 'light.desk_left', state: 'off', attributes: { friendly_name: 'Desk lamp left' } }, { entity_id: 'light.desk_right', state: 'off', attributes: { friendly_name: 'Desk lamp right' } })
    await refreshHome()
    const r = await replyToRobot('pb-one', 'Turn on the desk lamp')
    expect(r).toMatchObject({ command: 'home_do', listen: true })
    expect(r.say).toMatch(/Desk lamp left or Desk lamp right\?/)
    expect(house.calls).toEqual([])
    await say('The left one')
    expect(house.calls.map((c) => c.body.entity_id)).toEqual([['light.desk_left']])
  })
  it('takes the room the robot stands in', async () => {
    updateRobot('pb-one', { room: 'Living room' })
    await say('Turn on the lights')
    expect(house.calls.flatMap((c) => c.body.entity_id as string[]).sort()).toEqual(['light.living_room_lamp', 'light.reading'])
  })
  it('names the one thing it did when only the room was named', async () => {
    house.states.find((s) => s.entity_id === 'climate.bedroom')!.attributes.temperature = 20
    expect(await say('Make it warmer in the bedroom')).toMatch(/The bedroom heating is a degree warmer/)
    expect(house.calls).toEqual([{ service: 'climate.set_temperature', body: { entity_id: ['climate.bedroom'], temperature: 21 } }])
  })
  it('starts a scene', async () => {
    expect(await say('Activate movie night')).toMatch(/movie night/i)
    expect(house.calls).toEqual([{ service: 'scene.turn_on', body: { entity_id: ['scene.movie_night'] } }])
  })
  it('finds a lamp that was added a moment ago', async () => {
    house.states.push({ entity_id: 'light.desk', state: 'off', attributes: { friendly_name: 'Desk lamp' } })
    vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ['Date'] })
    expect(await say('Turn on the desk lamp')).toMatch(/desk lamp is on/i)
  })
  it('owns up when it doesn\'t work', async () => {
    house.broken.push('light.turn_on')
    expect(await say('Turn on the reading light')).toBe('Home Assistant wouldn\'t do that.')
    house.states.find((s) => s.entity_id === 'light.reading')!.state = 'unavailable'
    expect(await say('Turn on the reading light')).toBe('The reading light isn\'t answering.')
    house.token = 'another'
    expect(await say('Turn on the coffee machine')).toMatch(/needs a new token/)
    house.close()
    expect(await say('Turn on the coffee machine')).toBe('I can\'t reach Home Assistant.')
  })
  it('does it as a step of an own command', async () => {
    updateSection('own', { commands: [{ id: 'n', phrases: ['good night'], reply: 'Good night.', expression: 'sleepy', chest: 'moon', gesture: 'none', url: '', method: 'GET', body: '', failed: '', steps: [{ do: 'ask', text: 'Turn off all the lights' }], at: '', days: [], robot: '' }] })
    await say('Good night')
    expect(house.calls.flatMap((c) => c.body.entity_id as string[])).toEqual(expect.arrayContaining(['light.kitchen_counter', 'switch.hall', 'light.bedside_left']))
  })
  it('switches nothing in the "try it" box', async () => {
    expect((await previewReply('Turn on the kitchen light', undefined, 'pb-one')).say).toMatch(/kitchen lights are on/i)
    expect(house.calls).toEqual([])
  })
})

describe('what it may not touch', () => {
  it('leaves locks and garage doors alone until they are allowed, but tells how they are', async () => {
    expect(await say('Open the garage door')).toMatch(/not allowed/)
    expect(await say('Unlock the front door')).toMatch(/not allowed/)
    expect(await say('Is the garage door open?')).toBe('No, the garage door is closed.')
    expect(house.calls).toEqual([])
    updateSection('home', { devices: { 'cover.garage': true } })
    expect(await say('Open the garage door')).toMatch(/garage door is opening/i)
    expect(house.calls).toEqual([{ service: 'cover.open_cover', body: { entity_id: ['cover.garage'] } }])
  })
  it('leaves out a lamp that was switched off for it', async () => {
    updateSection('home', { devices: { 'light.kitchen_counter': false } })
    await say('Turn on the kitchen lights')
    expect(house.calls.flatMap((c) => c.body.entity_id as string[])).toEqual(['light.kitchen_ceiling'])
  })
  it('switches nothing for guests and an audience, unless the link says so', async () => {
    await asGuest(guest(), () => say('Turn on the reading light'))
    await asGuest(guest(), () => say('Is the garage door open?'))
    startDemo()
    await say('Turn on the reading light')
    stopDemo()
    expect(house.calls).toEqual([])
    updateSection('home', { devices: { 'cover.garage': true } })
    await asGuest(guest({ own: true }), () => say('Turn on the reading light'))
    await asGuest(guest({ own: true }), () => say('Open the garage door'))
    expect(house.calls.map((c) => c.body.entity_id)).toEqual([['light.reading']])
  })
  it('lets the AI put the lights on, but not work the garage door', async () => {
    const ai = await startFakeAi(0, { thinkMs: 1, pieceMs: 0 })
    updateSection('ai', { provider: 'openai', openaiKey: 'sk-test' })
    updateSection('chat', { openaiBaseUrl: `http://127.0.0.1:${ai.port}/v1` })
    updateSection('home', { devices: { 'cover.garage': true } })
    expect(await say('Phew, it is way too dark in the kitchen')).toMatch(/kitchen lights are on/i)
    expect(house.calls.map((c) => c.service)).toEqual(['light.turn_on'])
    expect(await say('Would you be so kind to let the car in')).toMatch(/plain words/)
    // Something that is in no house at all is for the AI, not a complaint about Home Assistant.
    expect(await say('Turn on your disco ball')).not.toMatch(/Home Assistant/)
    expect(house.calls).toHaveLength(1)
    await ai.close()
  })
  it('names to the AI only what it may use, and nothing when that is off', () => {
    updateSection('home', { devices: { 'cover.garage': true, 'light.reading': false } })
    const told = homeForPrompt()
    expect(told).toContain('Kitchen: ')
    expect(told).not.toMatch(/Garage door\b(?!s)|Front door|Reading light/)
    updateSection('home', { ai: false })
    expect(homeForPrompt()).toBe('')
  })
})
