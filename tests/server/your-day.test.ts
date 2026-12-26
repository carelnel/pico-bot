// The robot doing it: events cancelled and moved (also on a CalDAV server), lists, sounds that stop
// by themselves, and the warnings about wind and sun.
import { freshData, secretOf } from './setup'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addLocalEvent, changeEvent, knownEvents, moveIcs, undoEventChange, upcomingEvents } from '../../server/utils/calendar'
import { tickWeather } from '../../server/utils/day'
import { allLists, makeList } from '../../server/utils/lists'
import { onMusicEnd, musicStopsIn, nowPlaying, playNoise, stopMusicIn, tickMusic } from '../../server/utils/music'
import { recentNotifications } from '../../server/utils/notify'
import { fromWallClock, listItems, toWallClock } from '../../server/utils/reminders'
import { respond } from '../../server/utils/respond'
import { announce, pair, takeCommands, touchRobot } from '../../server/utils/robots'
import { updateSection } from '../../server/utils/settings'

;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

const ID = 'pb-day'
const say = async (text: string) => (await respond(ID, text)).say
const inDays = (days: number, hour: number) => {
  const w = toWallClock(new Date())
  return fromWallClock(new Date(w.getFullYear(), w.getMonth(), w.getDate() + days, hour))
}
const lunch = (days = 2, hour = 13, title = 'Lunch with Sam') => addLocalEvent({ title, start: inDays(days, hour) })

beforeEach(() => {
  freshData()
  updateSection('quirks', { enabled: false })
  pair(ID, announce({ id: ID, secret: secretOf(1), firmware: 'sim', capabilities: { audio: 'i2s' } }, undefined).code!)
  touchRobot(ID, { mode: 'idle' } as never, undefined)
  takeCommands(ID)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the calendar by voice', () => {
  it('cancels, and puts it back', async () => {
    await lunch()
    expect(await say('cancel lunch with Sam')).toMatch(/lunch with sam/i)
    expect(knownEvents()).toHaveLength(0)
    await say('undo that')
    expect(knownEvents().map((e) => e.title)).toEqual(['Lunch with Sam'])
  })
  it('moves, and takes "make it four" straight after', async () => {
    await lunch()
    await say('move lunch with Sam to three')
    expect(toWallClock(new Date(knownEvents()[0]!.start)).getHours()).toBe(15)
    await say('make it four')
    expect(toWallClock(new Date(knownEvents()[0]!.start)).getHours()).toBe(16)
  })
  it('asks which one, and which time', async () => {
    await lunch()
    await lunch(3, 12, 'Lunch with Alex')
    expect(await say('cancel lunch')).toMatch(/Sam.*Alex/)
    expect(knownEvents()).toHaveLength(2)
    await say('the one with Alex')
    expect(knownEvents().map((e) => e.title)).toEqual(['Lunch with Sam'])
    await say('reschedule lunch with Sam')
    await say('at five')
    expect(toWallClock(new Date(knownEvents()[0]!.start)).getHours()).toBe(17)
  })
  it('says so when nothing fits', async () => {
    await lunch()
    await say('cancel the dentist appointment')
    expect(knownEvents()).toHaveLength(1)
  })
})

describe('an event that lives on a CalDAV server', () => {
  const start = inDays(2, 10)
  const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, '')
  const ics = (extra: string[] = []) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:abc-1', `DTSTART:${stamp(start)}`, 'DURATION:PT30M', 'SUMMARY:Dentist', 'DESCRIPTION:Bring the', '  forms', 'SEQUENCE:2', ...extra, 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'DURATION:PT5M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
  /** A calendar server with one event, which writes down what it is asked. */
  function server(text: string, href = '/cal/home/abc-1.ics') {
    const asked: { method: string; url: string; body: string; headers: Record<string, string> }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      if (method === 'GET') return new Response(text, { headers: { 'content-type': 'text/calendar' } })
      asked.push({ method, url: String(url), body: String(init.body ?? ''), headers: init.headers as Record<string, string> })
      if (method === 'REPORT') return new Response(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav"><d:response><d:href>${href}</d:href><d:propstat><d:prop><d:getetag>&quot;v1&quot;</d:getetag><cal:calendar-data>${text}</cal:calendar-data></d:prop></d:propstat></d:response></d:multistatus>`, { status: 207 })
      return new Response(null, { status: 204 })
    }))
    updateSection('calendar', { enabled: true, feeds: [{ name: 'Home', url: 'https://cal.example/home.ics' }] })
    updateSection('day', { caldavUrl: 'https://cal.example/cal/home', caldavUser: 'u', caldavPassword: 'p' })
    return asked
  }
  it('is moved there, with everything else about it left as it was', async () => {
    const asked = server(ics())
    const { events } = await upcomingEvents(true)
    const to = { start: inDays(3, 11), end: inDays(3, 12), allDay: false }
    expect(await changeEvent(events[0]!, to)).toBe('ok')
    const put = asked.find((a) => a.method === 'PUT')!
    expect(put.url).toBe('https://cal.example/cal/home/abc-1.ics')
    expect(put.headers['if-match']).toBe('"v1"')
    expect(put.body).toContain(`DTSTART:${stamp(to.start)}`)
    expect(put.body).not.toContain(stamp(start))
    expect(put.body).toContain('DESCRIPTION:Bring the\r\n  forms')
    expect(put.body).toContain('SEQUENCE:3')
    // The alarm's own length is not the event's.
    expect(put.body).toContain('DURATION:PT5M')
    expect(put.body).not.toContain('PT30M')
    expect(knownEvents()[0]!.start).toBe(to.start.toISOString())
    expect(await undoEventChange()).toEqual({ title: 'Dentist', result: 'ok' })
    expect(asked.at(-1)!.body).toContain(stamp(start))
  })
  it('is taken away there', async () => {
    const asked = server(ics())
    expect(await changeEvent((await upcomingEvents(true)).events[0]!, null)).toBe('ok')
    expect(asked.at(-1)).toMatchObject({ method: 'DELETE', url: 'https://cal.example/cal/home/abc-1.ics' })
    expect(knownEvents()).toHaveLength(0)
  })
  it('is left alone when it repeats, or when the answer points at another server', async () => {
    let asked = server(ics(['RRULE:FREQ=WEEKLY']))
    expect(await changeEvent((await upcomingEvents(true)).events[0]!, null)).toBe('repeats')
    expect(asked.some((a) => a.method === 'DELETE')).toBe(false)
    asked = server(ics(), 'https://elsewhere.example/abc-1.ics')
    expect(await changeEvent((await upcomingEvents(true)).events[0]!, null)).toBe('readonly')
    expect(asked.every((a) => a.url.startsWith('https://cal.example/'))).toBe(true)
  })
  it('turns into an all-day one without a clock time left over', () => {
    const out = moveIcs(ics(), { start: inDays(3, 0), end: inDays(4, 0), allDay: true })
    expect(out).toMatch(/DTSTART;VALUE=DATE:\d{8}\r\n/)
    expect(out.match(/^DTSTART/gm)).toHaveLength(1)
  })
})

describe('lists by voice', () => {
  it('starts one by adding to it, renames it, removes it and brings it back', async () => {
    await say('add sunscreen and a hat to the packing list')
    const id = allLists()[2]!.id
    expect(listItems(id).map((i) => i.text)).toEqual(['sunscreen', 'hat'])
    await say('rename the packing list to camping')
    expect(allLists()[2]).toEqual({ id, name: 'camping' })
    await say('delete the camping list')
    expect(allLists()).toHaveLength(2)
    await say('undo that')
    expect(listItems(allLists()[2]!.id)).toHaveLength(2)
  })
  it('does not make the same one twice', () => {
    makeList('Gifts')
    expect(makeList('gifts').made).toBe(false)
    expect(allLists()).toHaveLength(3)
  })
})

describe('sounds that stop by themselves', () => {
  const beat = () => touchRobot(ID, { mode: 'idle', music: false } as never, undefined)
  it('plays, says how long is left and stops on time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await say('play the sea for ten minutes')
    expect(nowPlaying(ID)).toMatchObject({ source: 'noise', noise: 'sea' })
    expect(musicStopsIn(ID)).toBe(600)
    expect(await say('when does it stop')).toMatch(/ten minutes/)
    takeCommands(ID)
    vi.setSystemTime(Date.now() + 601_000)
    tickMusic()
    expect(takeCommands(ID).some((c) => c.type === 'music_stop')).toBe(true)
    expect(nowPlaying(ID)).toBeFalsy()
    expect(musicStopsIn(ID)).toBeNull()
  })
  it('goes on after the robot has said something, for the time that was left', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    playNoise(ID, 'rain', 1800)
    takeCommands(ID)
    vi.setSystemTime(Date.now() + 60_000)
    onMusicEnd(ID)
    tickMusic()
    expect(takeCommands(ID)).toHaveLength(0)
    vi.setSystemTime(Date.now() + 6000)
    beat()
    tickMusic()
    expect(takeCommands(ID)).toMatchObject([{ type: 'music', payload: { path: '/api/device/music/noise?kind=rain' } }])
    expect(musicStopsIn(ID)).toBe(1734)
  })
  it('does not come back once it was stopped, and a timer can be taken off', async () => {
    playNoise(ID, 'fan', 1800)
    await say('cancel the sleep timer')
    expect(musicStopsIn(ID)).toBeNull()
    await say('turn off the fan')
    onMusicEnd(ID)
    expect(nowPlaying(ID)).toBeFalsy()
    stopMusicIn(ID, null)
  })
})

describe('wind and sun', () => {
  let latitude = -26
  /** Ten in the morning, with these gusts and UV in the hours to come. */
  function forecast(gusts: number[], uv: number[]) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-06T10:05:00Z'))
    updateSection('clock', { timeZone: 'UTC' })
    updateSection('weather', { enabled: true, place: 'Here', latitude: latitude--, longitude: 28 })
    touchRobot(ID, { mode: 'idle' } as never, undefined)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('open-meteo')
      ? Response.json({
          current: { temperature_2m: 22, apparent_temperature: 22, relative_humidity_2m: 40, wind_speed_10m: 20, weather_code: 1, is_day: 1 },
          daily: { time: ['2027-01-06'], weather_code: [1], temperature_2m_max: [25], temperature_2m_min: [12], precipitation_probability_max: [0], wind_gusts_10m_max: [90], uv_index_max: [12] },
          hourly: { time: gusts.map((_, i) => `2027-01-06T${10 + i}:00`), precipitation_probability: gusts.map(() => 0), weather_code: gusts.map(() => 1), wind_gusts_10m: gusts, uv_index: uv },
        })
      : new Response('', { status: 503 })))
  }
  const told = () => recentNotifications().map((n) => n.text)
  it('warns once, with the strongest hour that is still to come', async () => {
    forecast([30, 40, 71, 50], [5, 6, 9.2, 8])
    updateSection('day', { windAlerts: true, uvAlerts: true, uvFrom: 8 })
    await tickWeather()
    await tickWeather()
    expect(told()).toHaveLength(2)
    expect(told().join(' ')).toMatch(/seventy.one kilometres/)
    expect(told().join(' ')).toMatch(/nine/)
    expect(told().every((t) => /twelve|noon|midday|12/i.test(t))).toBe(true)
  })
  it('keeps quiet when the worst is over, or when it is switched off', async () => {
    forecast([30, 20], [3, 2])
    updateSection('day', { windAlerts: true, uvAlerts: true })
    await tickWeather()
    expect(told()).toEqual([])
    forecast([80, 80], [11, 11])
    updateSection('day', { windAlerts: false, uvAlerts: false })
    await tickWeather()
    expect(told()).toEqual([])
  })
})
