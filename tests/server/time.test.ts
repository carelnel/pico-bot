import { freshData } from './setup'
import { beforeEach, describe, expect, it } from 'vitest'
import { addReminder, editReminder, fromWallClock, getReminder, takeDue, toWallClock, whenToDate } from '../../server/utils/reminders'
import { updateSection } from '../../server/utils/settings'
import { parseWhen } from '../../shared/when'

const zone = (timeZone: string) => void updateSection('clock', { timeZone })
/** A wall-clock date, the way parseWhen hands them out. */
const wall = (y: number, mo: number, d: number, h: number, m = 0) => new Date(y, mo - 1, d, h, m, 0, 0)

beforeEach(() => void freshData())

describe('wall-clock times as real moments', () => {
  it('uses the zone\'s summer or winter time of that date, not of today', () => {
    zone('Europe/London')
    expect(fromWallClock(wall(2027, 1, 15, 8)).toISOString()).toBe('2027-01-15T08:00:00.000Z')
    expect(fromWallClock(wall(2027, 7, 1, 8)).toISOString()).toBe('2027-07-01T07:00:00.000Z')
    zone('America/New_York')
    expect(fromWallClock(wall(2027, 1, 15, 8)).toISOString()).toBe('2027-01-15T13:00:00.000Z')
    expect(fromWallClock(wall(2027, 7, 1, 8)).toISOString()).toBe('2027-07-01T12:00:00.000Z')
  })

  it('gets the days around a clock change right', () => {
    zone('Europe/London') // clocks go forward on 28 March 2027 at 01:00, back on 31 October at 02:00
    expect(fromWallClock(wall(2027, 3, 28, 0, 30)).toISOString()).toBe('2027-03-28T00:30:00.000Z')
    expect(fromWallClock(wall(2027, 3, 28, 8)).toISOString()).toBe('2027-03-28T07:00:00.000Z')
    expect(fromWallClock(wall(2027, 10, 31, 8)).toISOString()).toBe('2027-10-31T08:00:00.000Z')
    // A time the clocks skip still lands somewhere sensible that morning.
    const skipped = fromWallClock(wall(2027, 3, 28, 1, 30))
    expect(Math.abs(skipped.getTime() - Date.parse('2027-03-28T01:00:00Z'))).toBeLessThanOrEqual(3600_000)
  })

  it('round-trips with toWallClock in zones with and without summer time', () => {
    for (const tz of ['Africa/Johannesburg', 'Europe/London', 'America/New_York', 'Australia/Sydney', 'Asia/Kolkata', 'Pacific/Chatham']) {
      zone(tz)
      for (const w of [wall(2027, 1, 10, 7, 45), wall(2027, 4, 20, 23, 5), wall(2027, 7, 4, 12, 0), wall(2027, 11, 20, 6, 30)]) {
        const back = toWallClock(fromWallClock(w))
        expect([tz, back.getFullYear(), back.getMonth(), back.getDate(), back.getHours(), back.getMinutes()]).toEqual([tz, w.getFullYear(), w.getMonth(), w.getDate(), w.getHours(), w.getMinutes()])
      }
    }
  })

  it('counts a delay from now, not through the wall clock', () => {
    zone('Europe/London')
    const when = parseWhen('in ten minutes', toWallClock(new Date()))!
    expect(Math.abs(whenToDate(when).getTime() - (Date.now() + 600_000))).toBeLessThan(2000)
  })
})

describe('times typed with a colon', () => {
  it.each([
    ['7:15 every weekday', 7, 15, 'weekdays', ''],
    ['every weekday at 7:15', 7, 15, 'weekdays', ''],
    ['stretch every day at 05:30', 5, 30, 'daily', 'stretch'],
    ['call the bank tomorrow at 14:05', 14, 5, '', 'call the bank'],
    ['tomorrow 3:30 pm tea', 15, 30, '', 'tea'],
    ['00:10 tomorrow', 0, 10, '', ''],
  ])('%s', (said, h, m, repeat, rest) => {
    const when = parseWhen(said, wall(2027, 1, 10, 12))!
    expect([when.at.getHours(), when.at.getMinutes(), when.repeat, when.rest]).toEqual([h, m, repeat, rest])
  })
})

describe('changing one by hand', () => {
  it('goes by the clock on the robots, and to a day that fits the repeat', () => {
    zone('Africa/Johannesburg')
    const year = new Date().getFullYear() + 1
    const saturday = [1, 2, 3, 4, 5, 6, 7].find((d) => new Date(year, 5, d).getDay() === 6)!
    const r = addReminder({ text: 'water the plants', dueAt: new Date(Date.now() + 3600_000) })
    expect(editReminder(r.id, { text: 'feed the cat', wall: wall(year, 6, saturday, 9, 30) })).toMatchObject({ text: 'feed the cat', repeat: '', dueAt: `${year}-06-0${saturday}T07:30:00.000Z` })
    // Weekdays, but a Saturday was picked: the Monday after.
    expect(toWallClock(new Date(editReminder(r.id, { repeat: 'weekdays' })!.dueAt)).getDay()).toBe(1)
    // A time that has been today is the next day's for one that repeats, and refused for one that doesn't.
    const daily = editReminder(r.id, { wall: wall(2026, 1, 5, 7), repeat: 'daily' })!
    expect(Date.parse(daily.dueAt) - Date.now()).toBeGreaterThan(0)
    expect(Date.parse(daily.dueAt) - Date.now()).toBeLessThanOrEqual(86_400_000)
    expect(toWallClock(new Date(daily.dueAt)).getHours()).toBe(7)
    expect(editReminder(r.id, { wall: wall(2026, 1, 5, 7), repeat: '' })).toBeNull()
    expect(getReminder(r.id)).toMatchObject({ repeat: 'daily', dueAt: daily.dueAt })
  })
})

describe('reminders that repeat', () => {
  it('keeps a daily alarm at the same time on the clock when the clocks change', () => {
    zone('Europe/London')
    const r = addReminder({ kind: 'alarm', text: 'up', dueAt: fromWallClock(wall(2027, 3, 27, 8)), repeat: 'daily' })
    expect(r.dueAt).toBe('2027-03-27T08:00:00.000Z')
    expect(takeDue(new Date('2027-03-27T08:00:01Z'))).toHaveLength(1)
    // The 28th is the first day of summer time: 8 o'clock is 07:00 UTC from now on.
    expect(getReminder(r.id)!.dueAt).toBe('2027-03-28T07:00:00.000Z')
    expect(takeDue(new Date('2027-03-28T07:00:01Z'))).toHaveLength(1)
    expect(getReminder(r.id)!.dueAt).toBe('2027-03-29T07:00:00.000Z')
  })

  it('goes off once, not once for every day the server was switched off', () => {
    zone('Africa/Johannesburg')
    const r = addReminder({ kind: 'reminder', text: 'pills', dueAt: fromWallClock(wall(2027, 5, 3, 9)), repeat: 'daily' })
    // The server comes back four days later, mid-afternoon.
    expect(takeDue(new Date('2027-05-07T13:00:00Z'))).toHaveLength(1)
    expect(takeDue(new Date('2027-05-07T13:00:05Z'))).toHaveLength(0)
    expect(getReminder(r.id)!.dueAt).toBe('2027-05-08T07:00:00.000Z')
    expect(getReminder(r.id)!.status).toBe('pending')
  })

  it('skips the weekend for a weekday reminder', () => {
    zone('Africa/Johannesburg')
    // 7 May 2027 is a Friday.
    const r = addReminder({ text: 'stand-up', dueAt: fromWallClock(wall(2027, 5, 7, 9)), repeat: 'weekdays' })
    takeDue(new Date('2027-05-07T07:00:01Z'))
    expect(getReminder(r.id)!.dueAt).toBe('2027-05-10T07:00:00.000Z')
  })

  it('marks a one-off done so it can never go off twice', () => {
    const r = addReminder({ text: 'once', dueAt: new Date(Date.now() - 1000) })
    expect(takeDue()).toHaveLength(1)
    expect(takeDue()).toHaveLength(0)
    expect(getReminder(r.id)!.status).toBe('done')
  })
})
