// Dates in its memory: found by the day or the month, brought up when they come round, once and by
// one robot, and ticked off when somebody answers.
import { freshData, secretOf } from './setup'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { startFakeAi } from '../../scripts/fake-ai.mjs'
import { makeBackup, restoreBackup } from '../../server/utils/backup'
import { gotIt, tickDates } from '../../server/utils/dates'
import { firstToday } from '../../server/utils/day'
import { startDemo } from '../../server/utils/demo'
import { kvSet, useDb } from '../../server/utils/db'
import { allMemories, clearMemories, editMemory, keepMemory, memoriesFor, memoryReplaced } from '../../server/utils/memory'
import { setNtfy } from '../../server/utils/phone'
import { greet } from '../../server/utils/quirks'
import { addReminder } from '../../server/utils/reminders'
import { respond } from '../../server/utils/respond'
import { announce, commandHistory, getRobot, markActive, pair, touchRobot } from '../../server/utils/robots'
import { getSettings, updateSection } from '../../server/utils/settings'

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

const [desk, kitchen] = ['pb-desk', 'pb-kitchen']
/** Sets the clock; the robots check in at that moment, without anybody touching them. */
function at(iso: string) {
  vi.setSystemTime(new Date(`${iso}Z`))
  for (const id of [desk, kitchen]) touchRobot(id, { mode: 'idle' }, undefined)
}
const said = (id?: string) => (id ? [id] : [desk, kitchen]).flatMap((r) => commandHistory(r, 80, undefined, true).filter((c) => c.type === 'say').map((c) => (c.payload as { text: string }).text)).reverse()
const say = async (words: string, id: string | null = desk) => (await respond(id, words)).say

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  freshData()
  vi.setSystemTime(new Date('2027-01-10T09:00:00Z'))
  for (const [id, name, n] of [[desk, 'Pico', 1], [kitchen, 'Botje', 2]] as const) pair(id, announce({ id, secret: secretOf(n), firmware: '0.17.0' }, undefined).code!, name)
  updateSection('clock', { timeZone: 'UTC' })
  updateSection('ai', { ownerName: 'Zebedee' })
  updateSection('quirks', { enabled: false })
  vi.setSystemTime(new Date('2027-01-10T09:05:00Z'))
  markActive(desk)
})
afterEach(() => vi.useRealTimers())

describe('keeping facts', () => {
  it('sorts them, finds the date and decides about reminding', () => {
    keepMemory('Zebedee\'s aunt\'s birthday is on the 14th of August.', 'learned')
    keepMemory('Zebedee started working on the 3rd of August 2018.', 'learned')
    keepMemory('Zebedee prefers trains over planes.', 'learned')
    keepMemory('The spare part arrives in March', 'told', 'work')
    expect(allMemories().map((m) => [m.topic, m.date?.repeat ?? null, m.remind])).toEqual([['dates', 'yearly', true], ['work', 'past', false], ['likes', null, false], ['work', 'once', false]])
  })
  it('puts a corrected birthday in the place of the wrong one', () => {
    keepMemory('Zebedee\'s aunt\'s birthday is on the 14th of August.')
    keepMemory('My aunt\'s birthday is on the 15th of August.')
    keepMemory('Zebedee\'s cousin\'s birthday is on the 15th of August.')
    expect(allMemories().map((m) => m.date?.day)).toEqual([15, 15])
    expect(allMemories()).toHaveLength(2)
  })
  it('gives the ones from before a category and a date too, and takes in birthdays that were kept apart', () => {
    clearMemories()
    useDb().prepare('INSERT INTO memories (text, created_at) VALUES (?, ?)').run('Zebedee\'s uncle\'s birthday is on the 8th of April.', '2026-12-26T01:00:00Z')
    kvSet('birthdays', [{ name: 'Sam', month: 3, day: 3 }])
    memoryReplaced()
    expect(allMemories().map((m) => [m.text, m.date?.month, m.remind])).toEqual([['Zebedee\'s uncle\'s birthday is on the 8th of April.', 4, true], ['Sam\'s birthday is on the 3rd of March.', 3, true]])
    memoryReplaced()
    expect(allMemories()).toHaveLength(2)
  })
  it('celebrates its owner\'s own birthday instead of reminding them of it', () => {
    keepMemory('Zebedee\'s birthday is on the 18th of May.')
    expect(allMemories()[0]!.remind).toBe(false)
    expect(getSettings().quirks.ownerBirthday).toBe('05-18')
  })
  it('leaves what was set by hand alone when the words change', () => {
    const id = keepMemory('The bins are green')!.id
    editMemory(id, { topic: 'work', date: { month: 4, day: 4, year: null, repeat: 'yearly' } })
    expect(editMemory(id, { text: 'The bins are blue' })).toMatchObject({ topic: 'work', date: { day: 4 }, remind: true })
    expect(editMemory(id, { text: 'The bins go on the 5th of May 2027' })).toMatchObject({ date: { day: 5, month: 5 }, remind: true })
    expect(editMemory(id, { remind: false })).toMatchObject({ remind: false })
    expect(editMemory(id, { text: 'The bins go on the 6th of May 2027' })).toMatchObject({ date: { day: 6 }, remind: false })
    const old = keepMemory('Zebedee started working on the 3rd of August 2018.')!.id
    expect(editMemory(old, { remind: true })).toMatchObject({ remind: true, date: { repeat: 'yearly', year: 2018 } })
  })
  it('comes back from a backup with everything beside it', () => {
    const id = keepMemory('Anna\'s birthday is on the 14th of August.')!.id
    editMemory(id, { remind: false, topic: 'people' })
    const saved = JSON.parse(JSON.stringify(makeBackup('0.0.0')))
    freshData()
    restoreBackup(saved)
    expect(allMemories()).toMatchObject([{ topic: 'people', remind: false, date: { day: 14 } }])
  })
})

describe('asking', () => {
  beforeEach(() => {
    keepMemory('Zebedee started working on the 3rd of August 2018.')
    keepMemory('Zebedee\'s work anniversary is on the 3rd of August.')
    keepMemory('Zebedee\'s aunt\'s birthday is on the 14th of August.')
    keepMemory('Zebedee\'s cousin\'s birthday is on the 9th of November.')
  })
  it('tells everything in a month at once', async () => {
    const answer = await say('Can you tell me what happens in August?')
    expect(answer).toContain('your work anniversary on the third of August and your aunt\'s birthday on the fourteenth of August')
    expect(answer).not.toContain('cousin')
    expect(await say('and in november?')).toContain('your cousin\'s birthday on the ninth of November')
  })
  it('answers for a single day, with the calendar and reminders', async () => {
    addReminder({ text: 'buy flowers', dueAt: new Date('2027-08-14T08:00:00Z') })
    const answer = await say('What\'s happening on the 14th of August?')
    expect(answer).toContain('On the fourteenth of August: your aunt\'s birthday.')
    expect(answer).toContain('buy flowers at eight')
  })
  it('knows when somebody\'s day is', async () => {
    expect(await say('When is my aunt\'s birthday?')).toMatch(/Your aunt's birthday is on the fourteenth of August/)
    expect(await say('How long until my work anniversary?')).toMatch(/days|weeks/)
  })
  it('says whose it is in a room with others', async () => {
    updateSection('ai', { callByName: false }, desk)
    expect(await say('When is my aunt\'s birthday?')).toContain('Zebedee\'s aunt\'s birthday is on')
    expect(await say('What happens in August?')).toContain('Zebedee\'s aunt\'s birthday')
    expect(await say('What happens in August?', kitchen)).toContain('your aunt\'s birthday')
  })
  it('reads back a category', async () => {
    expect(await say('What do you know about my work?')).toContain('started working')
  })
  it('leaves a day it knows nothing about to the AI, which is shown the dates', async () => {
    updateSection('ai', { provider: 'openai', openaiKey: 'sk-test' })
    await respond(desk, 'What happened on the 4th of March?')
    const call = ai.state.calls.at(-1)!
    expect(call.system).toContain('## Special dates')
    expect(call.system).toContain('(every year, next Saturday 14 August 2027: in 216 days)')
    updateSection('ai', { provider: 'none' })
    expect(await say('What happens in March?')).toMatch(/know of/)
  })
  it('keeps it from guests', async () => {
    startDemo()
    touchRobot(desk, { mode: 'idle' }, undefined)
    for (const q of ['What happens in August?', 'When is my aunt\'s birthday?', 'What do you know about my work?', 'What are my reminders?']) expect(await say(q), q).not.toMatch(/fourteenth|started working|your aunt's birthday is/)
  })
  it('shows the AI the facts for that month out of hundreds', () => {
    for (let i = 0; i < 120; i++) keepMemory(`Gadget number${i} belongs to shelf${i}`)
    const shown = memoriesFor('so what is it that goes on in august then').map((m) => m.text).join()
    expect(shown).toContain('aunt')
    expect(shown).toContain('anniversary')
  })
})

describe('bringing it up', () => {
  beforeEach(() => {
    keepMemory('Zebedee\'s aunt\'s birthday is on the 14th of August.')
  })
  it('a week before, the day before and on the day, by one robot, once each', async () => {
    for (const day of ['05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']) {
      for (const time of ['04:00', '09:30', '09:31', '15:00']) {
        at(`2027-08-${day}T${time}:00`)
        await tickDates()
      }
    }
    expect(said().map((t) => t.replace(/^.*?(In one week|Tomorrow|Today)/, '$1'))).toEqual(['In one week, on the fourteenth of August, it\'s your aunt\'s birthday.', 'Tomorrow is your aunt\'s birthday.', 'Today is your aunt\'s birthday.'])
    expect(said(kitchen)).toEqual([])
    expect(allMemories()[0]!.told.map((t) => [t.stage, t.seen])).toEqual([['week', null], ['before', null], ['day', null]])
  })
  it('says it once more when nobody was there, and ticks it off when somebody answers', async () => {
    at('2027-08-07T09:30:00')
    await tickDates()
    // Hours later somebody uses the kitchen robot: they may not have heard it.
    at('2027-08-07T13:00:00')
    markActive(kitchen)
    at('2027-08-07T13:01:00')
    await tickDates()
    expect(said(desk)).toHaveLength(1)
    expect(said(kitchen)).toHaveLength(1)
    // "Thanks", ten seconds after it.
    vi.setSystemTime(new Date('2027-08-07T13:01:10Z'))
    markActive(kitchen)
    await tickDates()
    expect(allMemories()[0]!.told).toMatchObject([{ stage: 'week', tries: 2, robotId: kitchen, seen: '2027-08-07T13:01:10.000Z' }])
    at('2027-08-07T16:00:00')
    markActive(desk)
    at('2027-08-07T16:02:00')
    await tickDates()
    expect(said()).toHaveLength(2)
  })
  it('waits for do not disturb, an empty chair and guests, and catches up on the days in between', async () => {
    updateSection('sound', { mode: 'dnd' }, desk)
    updateSection('sound', { mode: 'dnd' }, kitchen)
    at('2027-08-07T10:00:00')
    await tickDates()
    updateSection('sound', { mode: 'normal' }, desk)
    updateSection('presence', { enabled: true, quietWhenAway: true }, desk)
    touchRobot(desk, { mode: 'idle', present: false }, undefined)
    await tickDates()
    expect(said()).toEqual([])
    at('2027-08-09T10:00:00')
    touchRobot(desk, { mode: 'idle', present: true }, undefined)
    startDemo()
    await tickDates()
    expect(said()).toEqual([])
    updateSection('demo', { on: false })
    await tickDates()
    expect(said().join()).toContain('In five days')
  })
  it('does not when it is switched off, for that fact or for that moment', async () => {
    const other = keepMemory('The school play is on the 14th of August')!
    editMemory(other.id, { remind: false })
    updateSection('day', { dateDayBefore: false })
    at('2027-08-13T10:00:00')
    await tickDates()
    expect(said()).toEqual([])
    at('2027-08-14T10:00:00')
    await tickDates()
    expect(said()).toHaveLength(1)
    expect(said().join()).not.toContain('play')
    expect(gotIt(allMemories()[0]!.id)).toBe(true)
    expect(allMemories()[0]!.told[0]!.seen).toBeTruthy()
  })
  it('does not say straight back what it was only just told', async () => {
    at('2027-08-11T10:00:00')
    expect(await say('Remember that the plumber comes on the 12th of August')).toMatch(/remind you on the day/)
    editMemory(allMemories()[0]!.id, { remind: false })
    markActive(desk)
    at('2027-08-11T10:10:00')
    await tickDates()
    expect(said()).toEqual([])
    at('2027-08-12T10:10:00')
    await tickDates()
    expect(said().join()).toContain('Today: the plumber comes.')
  })
  it('goes to the phone when no robot is on or nobody is near one, and is said once you are back', async () => {
    const sent: { title: string; message: string; actions: { label: string }[] }[] = []
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url) !== 'https://ntfy.sh') throw new Error('offline')
      sent.push(JSON.parse(String(init!.body)))
      return new Response('')
    })
    setNtfy({ on: true, address: 'http://192.168.1.50:8095' })
    vi.setSystemTime(new Date('2027-08-13T07:00:00Z')) // (both robots are off)
    await tickDates()
    expect(sent).toEqual([]) // too early for a phone
    vi.setSystemTime(new Date('2027-08-13T10:00:00Z'))
    await tickDates()
    await tickDates()
    vi.setSystemTime(new Date('2027-08-13T10:30:00Z'))
    await tickDates()
    expect(sent.map((m) => [m.title, m.message, m.actions.map((a) => a.label)])).toEqual([['Your aunt\'s birthday', 'Tomorrow is your aunt\'s birthday.', ['Got it']]])
    // Not ticked off on the phone: the robot brings it up when somebody comes in.
    at('2027-08-13T17:00:00')
    markActive(desk)
    at('2027-08-13T17:01:00')
    await tickDates()
    expect(said()).toHaveLength(1)
    expect(sent).toHaveLength(1)
    // Said by a robot the first time: one message on the phone as well, whichever robot it was.
    at('2027-08-14T10:00:00')
    await tickDates()
    expect(said()).toHaveLength(2)
    expect(sent).toHaveLength(2)
  })
  it('never cheerfully about somebody who died', async () => {
    const m = keepMemory('Grandad died on the 9th of June 2019')!
    expect(m.remind).toBe(false)
    editMemory(m.id, { remind: true })
    at('2027-06-09T10:00:00')
    await tickDates()
    const sent = commandHistory(desk, 5, undefined, true).find((c) => c.type === 'say')!.payload
    expect(sent).toMatchObject({ expression: 'neutral', chest: 'heartbeat' })
    expect((sent as { text: string }).text).toContain('Today it\'s eight years since Grandad died.')
  })
})

describe('the first hello of the day', () => {
  beforeEach(() => {
    keepMemory('Zebedee\'s aunt\'s birthday is on the 14th of August.')
    updateSection('quirks', { enabled: true })
  })
  it('has it in the morning briefing, and does not say it again after', async () => {
    at('2027-08-13T07:10:00')
    expect(await say('Good morning')).toContain('Tomorrow is your aunt\'s birthday.')
    at('2027-08-13T10:00:00')
    await tickDates()
    expect(said()).toEqual([])
    expect(allMemories()[0]!.told).toMatchObject([{ stage: 'before', seen: expect.any(String) }])
    // Asked for, it says it again.
    expect(await say('Brief me')).toContain('Tomorrow is your aunt\'s birthday.')
  })
  it('comes with what is left of the day when that hello is late', async () => {
    addReminder({ text: 'ring the bank', dueAt: new Date('2027-08-13T15:00:00Z') })
    addReminder({ text: 'water the plants', dueAt: new Date('2027-08-14T15:00:00Z') })
    at('2027-08-13T13:10:00')
    await greet(getRobot(desk))
    expect(said().at(-1)).toContain('Tomorrow is your aunt\'s birthday.')
    expect(said().at(-1)).toContain('ring the bank at three')
    expect(said().at(-1)).not.toContain('plants')
    expect(firstToday('briefing')).toBe(false)
  })
})
