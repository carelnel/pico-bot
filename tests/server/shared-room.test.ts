// A robot in a shared room: whoever is talking need not be the owner, so nobody is called by the
// owner's name. The robot on the desk carries on as before.
import { freshData, secretOf } from './setup'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { startFakeAi } from '../../scripts/fake-ai.mjs'
import { fillTemplate, parsePersonality, speaksToOwner } from '../../shared/personality'
import { defaultReplies } from '../../shared/replies'
import { writeDiary } from '../../server/utils/ai'
import { baseVars, personalityFor } from '../../server/utils/character'
import { allMemories, keepMemory } from '../../server/utils/memory'
import { quirkStatus, tickQuirks, tryQuirk } from '../../server/utils/quirks'
import { announce, commandHistory, getRobot, pair, saveConversation, touchRobot } from '../../server/utils/robots'
import { respond, sampleReplies } from '../../server/utils/respond'
import { settingsFor, updateSection } from '../../server/utils/settings'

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

const desk = 'pb-desk'
const kitchen = 'pb-kitchen'
beforeEach(() => {
  freshData()
  for (const [id, name, n] of [[desk, 'Pico', 1], [kitchen, 'Botje', 2]] as const) {
    pair(id, announce({ id, secret: secretOf(n), firmware: '0.17.0' }, undefined).code!, name)
    touchRobot(id, { mode: 'idle' }, undefined)
  }
  updateSection('ai', { ownerName: 'Zebedee', provider: 'openai', openaiKey: 'sk-test' })
  updateSection('ai', { callByName: false }, kitchen)
})
afterEach(() => vi.useRealTimers())

const said = (id: string) => commandHistory(id, 50, undefined, true).filter((c) => c.type === 'say').map((c) => (c.payload as { text: string }).text)

describe('the lines it says', () => {
  it('tells speaking to the owner from speaking about them', () => {
    const vars = { owner: 'Zebedee', stranger: 'friend' }
    const fill = (line: string) => fillTemplate(line, vars)
    expect(fill('Hi {owner}!')).toBe('Hi friend!')
    expect(fill('{owner}, your timer\'s done!')).toBe('friend, your timer\'s done!')
    expect(fill('When you have a moment, {owner}: tea.')).toBe('When you have a moment, friend: tea.')
    expect(fill('This is {owner}\'s desk, and I\'ll tell {owner}.')).toBe('This is Zebedee\'s desk, and I\'ll tell Zebedee.')
    expect(fill('Careful. {owner} will want to know.')).toBe('Careful. Zebedee will want to know.')
    expect(fillTemplate('Hi {owner}!', { owner: 'Zebedee' })).toBe('Hi Zebedee!')
  })

  it('sorts every line that ships with the app the right way', () => {
    const about = new Set<string>()
    const lines = [
      ...Object.values(defaultReplies).flat(),
      ...readdirSync('personalities').flatMap((f) => Object.values(parsePersonality(f, readFileSync(join('personalities', f), 'utf8')).replies).flat()),
    ]
    for (const line of lines) for (const m of line.matchAll(/\{owner\}/g)) if (!speaksToOwner(line.slice(0, m.index), line.slice(m.index + m[0].length))) about.add(line)
    // Every line that still has the name in a shared room. A new line landing here should be about the owner, not said to them.
    expect([...about].sort()).toMatchInlineSnapshot(`
      [
        "Ah, that one is private. {owner} and I have our secrets. Try me on something else!",
        "Ahem. {owner} will be informed of your visit.",
        "Careful now. {owner} will want to know you stopped by.",
        "HEY! HEY! That's {owner}'s desk! I see you!",
        "Halt! I'm guarding this desk, and I'll tell {owner} you were here.",
        "Hello there. This desk belongs to {owner}, and I'm keeping an eye on it.",
        "Hey! That's {owner}'s desk! I can see you, you know.",
        "Hey! This is {owner}'s desk. I'm watching you.",
        "I beg your pardon. This is {owner}'s desk, and I am watching it.",
        "I keep {owner}'s things to myself when we have company. Want a joke instead?",
        "I see you. So will {owner}, when I tell on you.",
        "Intruder! Intruder! I'm telling {owner} everything!",
        "On guard. Nobody touches {owner}'s desk on my watch.",
        "Stop right there! I'm telling {owner}.",
        "That stays between me and {owner}. Ask me something else!",
      ]
    `)
  })

  it('leave the name out in the shared room only', async () => {
    const say = async (id: string, words: string) => (await respond(id, words)).say
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-05-18T14:20:00Z'))
    updateSection('clock', { timeZone: 'UTC' })
    updateSection('ai', { personality: 'reginald' })
    const lines: Record<string, string> = { [desk]: '', [kitchen]: '' }
    for (let i = 0; i < 6; i++) for (const id of [desk, kitchen]) lines[id] += await say(id, 'hello')
    expect(lines[desk]).toContain('Zebedee')
    expect(lines[kitchen]).not.toContain('Zebedee')
    for (const id of [desk, kitchen]) touchRobot(id, { mode: 'idle' }, undefined)
    await tryQuirk(getRobot(kitchen), 'greet')
    await tryQuirk(getRobot(desk), 'greet')
    expect(said(kitchen).join()).not.toContain('Zebedee')
    expect(said(desk).join()).toContain('Zebedee')
  })

  it('show that way on the Personality page too, and in the portal\'s own chat', async () => {
    const lines = async (id: string) => (await sampleReplies('pico', id)).replies.greeting_first!.lines.join()
    expect(await lines(desk)).toContain('Zebedee')
    expect(await lines(kitchen)).not.toContain('Zebedee')
    expect((await respond(null, 'goodbye', { as: kitchen })).say).not.toContain('Zebedee')
  })

  it('do so in a demo as well, whatever the switch says', async () => {
    updateSection('demo', { on: true, until: '' })
    expect(baseVars(await personalityFor(desk), desk)).toMatchObject({ stranger: 'friend' })
    updateSection('demo', { on: false })
    expect(baseVars(await personalityFor(desk), desk)).not.toHaveProperty('stranger')
  })
})

describe('the owner\'s birthday', () => {
  it('is told to the room, not wished to whoever is there', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-05-18T10:20:00Z'))
    updateSection('clock', { timeZone: 'UTC' })
    updateSection('quirks', { ownerBirthday: '05-18', enabled: true })
    for (const id of [desk, kitchen]) touchRobot(id, { mode: 'idle' }, undefined)
    expect(quirkStatus(getRobot(desk)).special).toBe('your birthday')
    expect(quirkStatus(getRobot(kitchen)).special).toBe('Zebedee\'s birthday')
    await tickQuirks()
    expect(said(desk).join()).toContain('Happy birthday')
    expect(said(kitchen).join()).toContain('Zebedee')
    expect(said(kitchen).join()).not.toMatch(/happy birthday/i)
  })

  it('is counted down to by name', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-05-11T10:20:00Z'))
    updateSection('quirks', { ownerBirthday: '05-18' })
    expect((await respond(kitchen, 'how many days until my birthday')).say).toContain('Zebedee\'s birthday')
    expect((await respond(desk, 'how many days until my birthday')).say).not.toContain('Zebedee')
  })
})

describe('the AI', () => {
  const prompt = async (id: string) => {
    ai.state.calls.length = 0
    await respond(id, 'I had a long day at the museum with my cousin')
    return ai.state.calls.find((c: { json: boolean }) => c.json)!.system as string
  }
  it('is told it can\'t know who is talking, and its examples don\'t use the name', async () => {
    const shared = await prompt(kitchen)
    expect(shared).toContain('Never assume it is Zebedee')
    expect(shared).toContain('Someone: ')
    expect(shared).not.toMatch(/^Zebedee:/m)
    expect(shared).toContain('on Zebedee\'s desk')
    const own = await prompt(desk)
    expect(own).not.toContain('Never assume it is')
    expect(own).toMatch(/^Zebedee:/m)
  })

  it('is told that the name in the settings wins over one it remembers, which stays remembered', async () => {
    keepMemory('Zebedee likes strong coffee')
    updateSection('ai', { ownerName: 'Zeb-uh-dee' })
    for (const id of [desk, kitchen]) {
      const told = await prompt(id)
      expect(told).toContain('Your owner is called Zeb-uh-dee, spelt exactly like that')
      expect(told).toContain('may have an older name')
    }
    expect(allMemories().map((m) => m.text)).toEqual(['Zebedee likes strong coffee'])
  })

  it('doesn\'t put what others said down to the owner in the diary', async () => {
    updateSection('chat', { diary: true })
    for (const id of [desk, kitchen]) for (const words of ['I am nervous about my interview', 'it is on Friday at the museum', 'wish me luck with all of it']) saveConversation(id, words, 'Good luck!', 'happy', 100)
    ai.state.calls.length = 0
    await writeDiary(kitchen, true)
    expect(ai.state.calls.at(-1)!.system + ai.state.calls.at(-1)!.heard).not.toContain('Zebedee')
    await writeDiary(desk, true)
    expect(ai.state.calls.at(-1)!.heard).toContain('Zebedee: ')
  })
})

describe('the setting', () => {
  it('is a robot\'s own, and on until switched off', () => {
    expect(settingsFor(desk).ai.callByName).toBe(true)
    expect(settingsFor(kitchen).ai).toMatchObject({ callByName: false, ownerName: 'Zebedee' })
  })
})
