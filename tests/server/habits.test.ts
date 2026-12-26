// Habits, the briefing you put together yourself, headlines, and reminders that follow you.
import { freshData, secretOf } from './setup'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { briefingText } from '../../server/utils/day'
import { startDemo } from '../../server/utils/demo'
import { useDb } from '../../server/utils/db'
import { addHabit, allHabits, answerHabit, habitView, tickHabits } from '../../server/utils/habits'
import { feedLinks, findFeed, forgetNews, readFeed } from '../../server/utils/news'
import { addListItems, addReminder, takeDue } from '../../server/utils/reminders'
import { respond } from '../../server/utils/respond'
import { announce, commandHistory, getRobot, markActive, pair, touchRobot } from '../../server/utils/robots'
import { fire } from '../../server/utils/scheduler'
import { getSettings, updateSection } from '../../server/utils/settings'
import { fullBriefing } from '../../shared/settings'

const rss = (name: string, ...titles: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${name}</title>${titles.map((t) => `<item><title>${t}</title><link>https://x</link></item>`).join('')}</channel></rss>`
const sites: Record<string, string> = {
  'https://news.example/': '<html><head><link rel="alternate" type="application/rss+xml" href="/world.xml"></head></html>',
  'https://news.example/world.xml': rss('Example News', '<![CDATA[Otters <b>return</b> to the river]]>', 'Bridge opens &amp; closes', 'A third one'),
  'https://blog.example/feed': '<feed xmlns="http://www.w3.org/2005/Atom"><title>Small Blog</title><entry><title type="html">Is tea a soup?</title></entry></feed>',
}
vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
  const body = sites[String(url)]
  if (body === undefined) return new Response('', { status: 404 })
  return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
}))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => readdirSync('personalities'), getItem: async (key: string) => readFileSync(join('personalities', key), 'utf8') })

const [desk, kitchen] = ['pb-desk', 'pb-kitchen']
function at(iso: string, present: { desk?: boolean; kitchen?: boolean } = {}) {
  vi.setSystemTime(new Date(`${iso}Z`))
  touchRobot(desk, { mode: 'idle', present: present.desk ?? null }, undefined)
  touchRobot(kitchen, { mode: 'idle', present: present.kitchen ?? null }, undefined)
}
const said = (id: string) => commandHistory(id, 80, undefined, true).filter((c) => c.type === 'say').map((c) => (c.payload as { text: string }).text).reverse()
const say = async (words: string, id: string = desk) => (await respond(id, words)).say

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  freshData()
  forgetNews()
  // A Monday.
  vi.setSystemTime(new Date('2027-01-11T09:00:00Z'))
  for (const [id, name, n] of [[desk, 'Pico', 1], [kitchen, 'Botje', 2]] as const) pair(id, announce({ id, secret: secretOf(n), firmware: '0.17.0' }, undefined).code!, name)
  updateSection('clock', { timeZone: 'UTC' })
  updateSection('ai', { ownerName: 'Zebedee' })
  updateSection('quirks', { enabled: false })
  vi.setSystemTime(new Date('2027-01-11T09:05:00Z'))
  markActive(desk)
})
afterEach(() => vi.useRealTimers())

describe('habits', () => {
  it('asks at its time, once, and takes the yes', async () => {
    expect(await say('Ask me every day at six pm if I did my exercises')).toMatch(/did you do your exercises/i)
    expect(allHabits()).toMatchObject([{ text: 'do your exercises', at: '18:00' }])
    at('2027-01-11T17:59:00')
    await tickHabits()
    expect(said(desk).filter((t) => /did you/i.test(t))).toHaveLength(0)
    at('2027-01-11T18:00:10')
    await tickHabits()
    await tickHabits()
    expect([...said(desk), ...said(kitchen)].filter((t) => /did you do your exercises/i.test(t))).toHaveLength(1)
    await say('Yes, I did')
    expect(allHabits()[0]!.log).toEqual({ '2027-01-11': true })
    // The question has been answered: a yes now is no longer about it.
    at('2027-01-11T19:10:00')
    await tickHabits()
    expect([...said(desk), ...said(kitchen)].filter((t) => /did you do your exercises/i.test(t))).toHaveLength(1)
  })
  it('asks once more when nobody answered, and then lets it be', async () => {
    addHabit({ text: 'floss', days: [1], at: '18:00' })
    for (const t of ['18:00:10', '18:30:00', '18:50:00', '19:50:00', '20:50:00']) {
      at(`2027-01-11T${t}`)
      // The second time only when somebody has been about.
      if (t === '18:30:00') markActive(desk)
      await tickHabits()
    }
    expect([...said(desk), ...said(kitchen)].filter((t) => /did you floss/i.test(t))).toHaveLength(2)
    at('2027-01-12T18:00:10')
    await tickHabits()
    expect([...said(desk), ...said(kitchen)].filter((t) => /did you floss/i.test(t))).toHaveLength(2)
  })
  it('hears "I took my pills" by itself, and celebrates three in a row', async () => {
    const h = addHabit({ text: 'take your pills', days: [0, 1, 2, 3, 4, 5, 6], at: '20:00' })!
    answerHabit(h.id, true, '2027-01-09')
    answerHabit(h.id, true, '2027-01-10')
    const r = await respond(desk, 'I took my pills')
    expect(r).toMatchObject({ command: 'habit_done', gesture: 'cheer' })
    expect(r.say).toMatch(/three days in a row/i)
    expect(await say('How are my habits going?')).toMatch(/take your pills: three days in a row/i)
    await say('I didn\'t take my pills')
    expect(habitView(allHabits()[0]!)).toMatchObject({ streak: 0, best: 2 })
    await say('stop the pills habit')
    expect(allHabits()).toEqual([])
  })
  it('does not bring them up in front of an audience', async () => {
    addHabit({ text: 'floss', days: [1], at: '18:00' })
    at('2027-01-11T18:00:10')
    startDemo(desk)
    startDemo(kitchen)
    await tickHabits()
    expect([...said(desk), ...said(kitchen)].filter((t) => /floss/i.test(t))).toHaveLength(0)
  })
})

describe('the briefing', () => {
  it('says the parts you chose, in your order, and others at weekends', async () => {
    addReminder({ kind: 'reminder', text: 'water the ferns', dueAt: new Date('2027-01-11T15:00:00Z'), robotId: null })
    addListItems('todo', ['post the letter'])
    addHabit({ text: 'floss', days: [1], at: '18:00' })
    updateSection('day', { briefingSameAllWeek: false, briefingWeekdays: fullBriefing([{ key: 'todo', on: true }, { key: 'habits', on: true }, { key: 'reminders', on: true }]), briefingWeekends: fullBriefing([{ key: 'news', on: true }]), newsFeeds: [{ name: 'Example News', url: 'https://news.example/world.xml' }], newsCount: 2 })
    const monday = await briefingText(desk)
    expect(monday.indexOf('post the letter')).toBeGreaterThan(0)
    expect(monday.indexOf('floss')).toBeGreaterThan(monday.indexOf('post the letter'))
    expect(monday.indexOf('water the ferns')).toBeGreaterThan(monday.indexOf('floss'))
    expect(monday).not.toMatch(/otters|calendar/i)
    at('2027-01-16T09:00:00')
    const saturday = await briefingText(desk)
    expect(saturday).toMatch(/From Example News: Otters return to the river\. Bridge opens (?:&|and) closes\./)
    expect(saturday).not.toMatch(/post the letter|third one/i)
  })
  it('keeps what was switched off before there were parts', () => {
    useDb().prepare('INSERT OR REPLACE INTO settings (section, value, updated_at) VALUES (?, ?, \'\')').run('day', JSON.stringify({ briefingWeather: false, briefingCalendar: true, briefingReminders: false }))
    const { briefingWeekdays, briefingWeekends } = getSettings().day
    expect(briefingWeekdays.filter((p) => p.on).map((p) => p.key)).toEqual(['dates', 'countdown', 'calendar', 'habits'])
    expect(briefingWeekends).toEqual(briefingWeekdays)
  })
})

describe('headlines', () => {
  it('reads RSS and Atom, and nothing else', () => {
    expect(readFeed(sites['https://news.example/world.xml']!)).toEqual({ name: 'Example News', titles: ['Otters return to the river', 'Bridge opens & closes', 'A third one'] })
    expect(readFeed(sites['https://blog.example/feed']!)).toEqual({ name: 'Small Blog', titles: ['Is tea a soup?'] })
    expect(readFeed('<html><title>No feed</title></html>')).toBeNull()
    expect(feedLinks('<link type="application/rss+xml" href="javascript:alert(1)"><link type="application/atom+xml" href="a.xml">', 'https://x.example/b/')).toEqual(['https://x.example/b/a.xml'])
  })
  it('finds the feed behind a site', async () => {
    expect((await findFeed('news.example'))?.feed).toEqual({ name: 'Example News', url: 'https://news.example/world.xml' })
    sites['https://blog.example/'] = '<html></html>'
    expect((await findFeed('blog.example'))?.feed).toEqual({ name: 'Small Blog', url: 'https://blog.example/feed' })
    sites['https://none.example/'] = '<html></html>'
    expect(await findFeed('none.example')).toBeNull()
  })
  it('takes turns between the sites, and says so when none are picked', async () => {
    expect(await say('What\'s in the news?')).toMatch(/don't follow any news sites/i)
    updateSection('day', { newsFeeds: [{ name: 'Example News', url: 'https://news.example/world.xml' }, { name: 'Small Blog', url: 'https://blog.example/feed' }] })
    expect(await say('Read me the headlines')).toMatch(/Otters return.*From Small Blog: Is tea a soup\?/)
  })
})

describe('reminders that follow you', () => {
  const both = () => updateSection('presence', { enabled: true })
  async function goesOff(kind: 'reminder' | 'timer' | 'alarm', robotId: string | null, present: { desk?: boolean; kitchen?: boolean }) {
    addReminder({ kind, text: 'stir the soup', dueAt: new Date('2027-01-11T10:00:00Z'), robotId })
    at('2027-01-11T10:00:01', present)
    for (const r of takeDue()) await fire(r)
    return [desk, kitchen].filter((id) => commandHistory(id, 80, undefined, true).some((c) => ['say', 'alert', 'show'].includes(c.type) && JSON.stringify(c.payload).match(/stir the soup/i)))
  }
  it('go off where you are, not where they were set', async () => {
    both()
    expect(getRobot(desk)).toBeTruthy()
    expect(await goesOff('reminder', desk, { desk: false, kitchen: true })).toEqual([kitchen])
  })
  it('stay put when nobody is seen, and when it is switched off', async () => {
    both()
    expect(await goesOff('reminder', desk, { desk: false, kitchen: false })).toEqual([desk])
  })
  it('stay put when it is switched off', async () => {
    both()
    updateSection('day', { followMe: false })
    expect(await goesOff('reminder', desk, { desk: false, kitchen: true })).toEqual([desk])
  })
  it('a timer rings where it was set as well', async () => {
    both()
    expect(await goesOff('timer', desk, { desk: false, kitchen: true })).toEqual([desk, kitchen])
  })
  it('an alarm stays by the bed', async () => {
    both()
    expect(await goesOff('alarm', desk, { desk: false, kitchen: true })).toEqual([desk])
  })
})
