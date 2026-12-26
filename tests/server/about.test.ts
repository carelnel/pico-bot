// What the robot knows about itself, and what it puts on its screen when it is asked.
import { freshData, secretOf } from './setup'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { startFakeAi } from '../../scripts/fake-ai.mjs'
import { cardScale, figureCard, makeCard } from '../../shared/card'
import { commandSchema } from '../../shared/protocol'
import { aboutForPrompt, cardAsked } from '../../server/utils/about'
import { FIRMWARE_VERSION } from '../../server/utils/firmware'
import { respond, tellRobot } from '../../server/utils/respond'
import { announce, commandHistory, pair, touchRobot } from '../../server/utils/robots'
import { settingsFor, updateSection } from '../../server/utils/settings'
import { ensureVirtual } from '../../server/utils/virtual'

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

const id = 'pb-desk'
beforeEach(() => {
  freshData()
  process.env.PUBLIC_URL = 'http://192.168.1.20:8095'
  pair(id, announce({ id, secret: secretOf(1), firmware: '0.17.0' }, undefined).code!, 'Pico')
  touchRobot(id, { mode: 'idle', ip: '192.168.1.42', ssid: 'Koffie Huis', rssi: -50, uptime: 7300, firmware: '0.17.0' }, undefined)
  updateSection('ai', { provider: 'openai', openaiKey: 'sk-test' })
})
afterAll(() => { delete process.env.PUBLIC_URL })

describe('the layout of a card', () => {
  it('fits every value on the round screen', () => {
    expect(makeCard('Version', '0.17.0')).toEqual({ title: 'VERSION', lines: ['0.17.0'], seconds: 5 })
    expect(makeCard('Address', '192.168.100.123')!.lines).toEqual(['192.168.', '100.123'])
    expect(makeCard('Address', '10.0.0.5')!.lines).toEqual(['10.0.0.5'])
    expect(makeCard('Portal', '192.168.1.20:8095')!.lines).toEqual(['192.168.', '1.20', ':8095'])
    expect(makeCard('Wi-Fi', 'Café Zoë 5G')!.lines.join(' ')).toBe('Cafe Zoe 5G')
    for (const name of ['x'.repeat(32), 'My-Very-Long-Network-Name-At-Home', 'a b c d e f g h i j k l m n o p', '家のWiFi']) {
      const card = makeCard('Wi-Fi', name.slice(0, 32))!
      expect(card.lines.length, name).toBeLessThanOrEqual(3)
      for (const line of card.lines) expect(line.length * 8 * cardScale(card.lines), name).toBeLessThanOrEqual(208)
      expect(commandSchema.safeParse({ type: 'text', text: 'x', card }).success, name).toBe(true)
    }
    expect(makeCard('Wi-Fi', '家')).toBeNull()
  })

  it('takes a figure from the AI, never a sentence', () => {
    expect(figureCard('8,849 m')!.lines).toEqual(['8,849 m'])
    expect(figureCard('hello there')).toBeNull()
    expect(figureCard('I think it is 8849 metres')).toBeNull()
  })
})

describe('asking the robot about itself', () => {
  it('knows its version however it is asked, and shows it', async () => {
    const r = await respond(id, 'What version of the firmware are you running right now?')
    expect(r).toMatchObject({ source: 'command', command: 'version', card: { title: 'VERSION', lines: ['0.17.0'] } })
    // In words no command knows, the AI answers from the same facts; the number on the screen is the server's own.
    const other = await respond(id, 'I was wondering about the firmware inside you, any idea?')
    expect(other).toMatchObject({ source: 'ai', card: { lines: ['0.17.0'] } })
    expect(other.say).toContain('0 point 17 point 0')
  })

  it('gives its address, its Wi-Fi and the portal', async () => {
    const address = await respond(id, 'What\'s your IP address?')
    expect(address.say).toContain('192 dot 168 dot 1 dot 42')
    expect(address.card!.lines).toEqual(['192.168.', '1.42'])
    const wifi = await respond(id, 'What Wi-Fi are you on?')
    expect(wifi.say).toContain('Koffie Huis')
    expect(wifi.card!.lines.join(' ')).toBe('Koffie Huis')
    expect((await respond(id, 'What\'s the address of your portal?')).say).toContain('port 8095')
  })

  it('says it is virtual when it is', async () => {
    const v = ensureVirtual(FIRMWARE_VERSION).id
    const version = await respond(v, 'what version are you')
    expect(version.say).toContain('virtual')
    expect(version.card!.lines).toEqual([FIRMWARE_VERSION])
    const address = await respond(v, 'what\'s your ip address')
    expect(address.say).toContain('browser tab')
    expect(address.card!.title).toBe('PORTAL')
    expect(aboutForPrompt(v, settingsFor(v), false)).toContain('You are the virtual robot')
  })

  it('sends the card along when the sentence was typed in the portal', async () => {
    await tellRobot(id, 'what version are you')
    const say = commandHistory(id, 20, undefined, true).find((c) => c.type === 'say')!
    expect(say.payload).toMatchObject({ card: { title: 'VERSION', lines: ['0.17.0'] } })
  })
})

describe('when it shows text at all', () => {
  it('never in ordinary conversation, and a figure only when that is switched on', async () => {
    expect((await respond(id, 'tell me something nice about mondays')).card).toBeUndefined()
    expect((await respond(id, 'How high is Mount Everest?')).card).toBeUndefined()
    expect((await respond(id, 'what is 12 times 12')).card).toBeUndefined()
    updateSection('chat', { onScreen: 'answers' }, id)
    expect((await respond(id, 'How high is Mount Everest?')).card!.lines).toEqual(['8,849 m'])
    expect((await respond(id, 'what is 12 times 12')).card!.lines).toEqual(['144'])
    updateSection('chat', { onScreen: 'off' }, id)
    const quiet = await respond(id, 'what version are you')
    expect(quiet.card).toBeUndefined()
    expect(quiet.say).toContain('0 point 17')
  })

  it('keeps the home network to itself in front of an audience', async () => {
    updateSection('demo', { on: true })
    for (const question of ['What\'s your IP address?', 'What Wi-Fi are you on?', 'What\'s the address of your portal?']) {
      const r = await respond(id, question)
      expect(r.card, question).toBeUndefined()
      expect(r.say, question).not.toMatch(/192|Koffie/)
    }
    const prompt = aboutForPrompt(id, settingsFor(id), true)
    expect(prompt).not.toMatch(/192\.168|Koffie/)
    expect(cardAsked('address', id, settingsFor(id), true)).toBeNull()
    expect((await respond(id, 'what version are you')).card!.lines).toEqual(['0.17.0'])
  })
})
