import { freshData } from './setup'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addLocalEvent, knownEvents, ownCalendarIcs, upcomingEvents } from '../../server/utils/calendar'
import { eventsOn } from '../../server/utils/day'
import { fromWallClock, toWallClock } from '../../server/utils/reminders'
import { updateSection } from '../../server/utils/settings'

const zone = (timeZone: string) => void updateSection('clock', { timeZone })
const pad = (n: number) => String(n).padStart(2, '0')
/** yyyymmdd of a wall-clock date some days from today, on the robots' clock. */
function wallDay(offset: number): { stamp: string; date: Date } {
  const w = toWallClock(new Date())
  const date = new Date(w.getFullYear(), w.getMonth(), w.getDate() + offset)
  return { stamp: `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`, date }
}

function feed(ics: string) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(ics, { status: 200, headers: { 'content-type': 'text/calendar' } })))
  updateSection('calendar', { enabled: true, feeds: [{ name: 'Home', url: 'https://calendar.example/home.ics' }] })
}

beforeEach(() => void freshData())
afterEach(() => void vi.unstubAllGlobals())

describe('all-day events', () => {
  // The server's own zone is whatever the tests run in; the robots' zone is set here. Far east,
  // far west and the owner's: an all-day event must land on its own day in each, and only there.
  for (const tz of ['Africa/Johannesburg', 'America/Los_Angeles', 'Pacific/Auckland', 'Europe/London']) {
    it(`from a calendar link land on one day, not two (${tz})`, async () => {
      zone(tz)
      const tomorrow = wallDay(1)
      const after = wallDay(2)
      feed(['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:birthday', `DTSTART;VALUE=DATE:${tomorrow.stamp}`, `DTEND;VALUE=DATE:${after.stamp}`, 'SUMMARY:Mum\'s birthday', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'))
      const { events, errors } = await upcomingEvents(true)
      expect(errors).toEqual([])
      expect(eventsOn(events, 0).map((e) => e.title)).toEqual([])
      expect(eventsOn(events, 1).map((e) => e.title)).toEqual(['Mum\'s birthday'])
      expect(eventsOn(events, 2).map((e) => e.title)).toEqual([])
    })

    it(`said to the robot without a time land on one day, not two (${tz})`, async () => {
      zone(tz)
      const tomorrow = wallDay(1).date
      await addLocalEvent({ title: 'Dentist', start: fromWallClock(new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 9)), allDay: true })
      const events = knownEvents()
      expect(eventsOn(events, 0)).toHaveLength(0)
      expect(eventsOn(events, 1).map((e) => e.title)).toEqual(['Dentist'])
      expect(eventsOn(events, 2)).toHaveLength(0)
    })
  }

  it('that last several days are on each of them', async () => {
    zone('Africa/Johannesburg')
    feed(['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:trip', `DTSTART;VALUE=DATE:${wallDay(1).stamp}`, `DTEND;VALUE=DATE:${wallDay(4).stamp}`, 'SUMMARY:Trip', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'))
    const { events } = await upcomingEvents(true)
    expect([0, 1, 2, 3, 4].map((d) => eventsOn(events, d).length)).toEqual([0, 1, 1, 1, 0])
  })
})

describe('calendar links', () => {
  it('repeat an event at the same time on the clock across a clock change', async () => {
    zone('Europe/London')
    vi.useFakeTimers({ now: new Date('2027-03-26T12:00:00Z'), toFake: ['Date'] })
    try {
      feed(['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:standup', 'DTSTART;TZID=Europe/London:20270326T080000', 'DTEND;TZID=Europe/London:20270326T083000', 'RRULE:FREQ=DAILY;COUNT=5', 'SUMMARY:Stand-up', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'))
      const { events } = await upcomingEvents(true)
      const hours = events.map((e) => toWallClock(new Date(e.start)).getHours())
      expect(hours.length).toBeGreaterThanOrEqual(4)
      expect(new Set(hours)).toEqual(new Set([8]))
    } finally {
      vi.useRealTimers()
    }
  })

  it('report a link that fails or is far too big, and keep the robot\'s own events', async () => {
    zone('Africa/Johannesburg')
    await addLocalEvent({ title: 'Own thing', start: new Date(Date.now() + 3600_000) })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x'.repeat(1000), { status: 200, headers: { 'content-length': String(50 * 1024 * 1024) } })))
    updateSection('calendar', { enabled: true, feeds: [{ name: 'Huge', url: 'https://calendar.example/huge.ics' }] })
    const big = await upcomingEvents(true)
    expect(big.errors[0]).toContain('too big')
    expect(big.events.map((e) => e.title)).toEqual(['Own thing'])
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })))
    const down = await upcomingEvents(true)
    expect(down.errors[0]).toContain('500')
    expect(down.events.map((e) => e.title)).toEqual(['Own thing'])
  })
})

describe('the robot\'s own calendar as a feed', () => {
  it('escapes what was said, so a title can\'t add lines of its own', async () => {
    zone('Africa/Johannesburg')
    await addLocalEvent({ title: 'Lunch; with, Sam\nEND:VCALENDAR', start: new Date('2027-05-07T10:00:00Z'), location: 'Café\r\nATTENDEE:mailto:x@example.com' })
    const ics = ownCalendarIcs()
    expect(ics.split('\r\n').filter((l) => l === 'END:VCALENDAR')).toHaveLength(1)
    expect(ics).toContain('SUMMARY:Lunch\\; with\\, Sam\\nEND:VCALENDAR')
    expect(ics).not.toMatch(/^ATTENDEE/m)
    expect(ics).toContain('DTSTART:20270507T100000Z')
  })
})

describe('a calendar link that was taken out', () => {
  it('stops being announced straight away', async () => {
    zone('Africa/Johannesburg')
    const soon = new Date(Date.now() + 20 * 60_000).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
    feed(['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:m', `DTSTART:${soon}`, `DTEND:${soon}`, 'SUMMARY:Old meeting', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'))
    await upcomingEvents(true)
    expect(knownEvents().map((e) => e.title)).toEqual(['Old meeting'])
    updateSection('calendar', { feeds: [] })
    expect(knownEvents()).toEqual([])
    updateSection('calendar', { enabled: false, feeds: [{ name: 'Home', url: 'https://calendar.example/home.ics' }] })
    expect(knownEvents()).toEqual([])
  })
})
