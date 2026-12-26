import { describe, expect, it } from 'vitest'
import { bestOf, daysLabel, habitIn, habitText, isMilestone, parseHabit, streakOf, yesOrNo } from '../shared/habits'
import { matchCommand } from '../shared/commands'
import { briefingFor, daySettings, defaultSettings, fullBriefing } from '../shared/settings'

// Wednesday 13 January 2027.
const wed = new Date(2027, 0, 13, 12)
const all = [0, 1, 2, 3, 4, 5, 6]

describe('streaks', () => {
  it('counts days in a row, and does not hold today against you yet', () => {
    const log = { '2027-01-10': true, '2027-01-11': true, '2027-01-12': true }
    expect(streakOf({ days: all, log }, wed)).toBe(3)
    expect(streakOf({ days: all, log: { ...log, '2027-01-13': true } }, wed)).toBe(4)
    expect(streakOf({ days: all, log: { ...log, '2027-01-13': false } }, wed)).toBe(0)
    expect(streakOf({ days: all, log: { '2027-01-10': true, '2027-01-12': true } }, wed)).toBe(1)
    expect(streakOf({ days: all, log: {} }, wed)).toBe(0)
  })
  it('steps over the days it is not for', () => {
    // Friday, Monday and Tuesday: a weekend in between breaks nothing.
    const log = { '2027-01-08': true, '2027-01-11': true, '2027-01-12': true }
    expect(streakOf({ days: [1, 2, 3, 4, 5], log }, wed)).toBe(3)
    expect(streakOf({ days: all, log }, wed)).toBe(2)
  })
  it('remembers the best one, and knows which to celebrate', () => {
    const log = { '2027-01-04': true, '2027-01-05': true, '2027-01-06': true, '2027-01-07': false, '2027-01-12': true }
    expect(bestOf({ days: all, log }, wed)).toBe(3)
    expect([1, 2, 3, 7, 8, 30, 365, 400, 401].filter(isMilestone)).toEqual([3, 7, 30, 365, 400])
  })
})

describe('habits in words', () => {
  it('turns what you say into what it asks', () => {
    expect(habitText('I did my exercises')).toBe('do your exercises')
    expect(habitText('to take my pills.')).toBe('take your pills')
    expect(habitText('I\'ve read for 20 minutes')).toBe('read for 20 minutes')
  })
  it('hears the days and the time', () => {
    expect(parseHabit('do my exercises every weekday at six pm', wed)).toEqual({ text: 'do your exercises', days: [1, 2, 3, 4, 5], at: '18:00' })
    expect(parseHabit('read every day at 21:30', wed)).toEqual({ text: 'read', days: all, at: '21:30' })
    expect(parseHabit('water the plants every saturday at 10 am', wed)).toEqual({ text: 'water the plants', days: [6], at: '10:00' })
    expect(parseHabit('floss', wed)).toEqual({ text: 'floss', days: all, at: '18:00' })
    expect(daysLabel([5, 1])).toBe('Mon, Fri')
    expect([daysLabel(all), daysLabel([1, 2, 3, 4, 5]), daysLabel([0, 6])]).toEqual(['every day', 'weekdays', 'weekends'])
  })
  it('finds the one you mean, and no other', () => {
    const habits = [{ text: 'do your exercises' }, { text: 'take your pills' }, { text: 'read for 20 minutes' }]
    expect(habitIn('I did my exercises', habits)?.text).toBe('do your exercises')
    expect(habitIn('exercise', habits)?.text).toBe('do your exercises')
    expect(habitIn('took my pills', habits)?.text).toBe('take your pills')
    expect(habitIn('took the bus', habits)).toBeNull()
    expect(habitIn('took my pills to the pharmacy', habits)).toBeNull()
    expect(habitIn('did it', habits)).toBeNull()
  })
  it('hears a yes and a no, and leaves everything else alone', () => {
    for (const t of ['Yes', 'yes I did', 'Yep!', 'I did', 'done', 'yes, all done']) expect(yesOrNo(t), t).toBe(true)
    for (const t of ['No', 'not yet', 'No, I didn\'t', 'nope', 'I forgot']) expect(yesOrNo(t), t).toBe(false)
    for (const t of ['no more music', 'what time is it', 'yes please play a song', 'set a timer']) expect(yesOrNo(t), t).toBeNull()
  })
  it('knows the commands', () => {
    expect(matchCommand('Ask me every day at six if I did my exercises')).toMatchObject({ key: 'habit_new' })
    expect(matchCommand('New habit: read for 20 minutes every weekday at nine pm')).toMatchObject({ key: 'habit_new' })
    expect(matchCommand('stop the exercises habit')).toMatchObject({ key: 'habit_stop', text: 'exercises' })
    expect(matchCommand('How are my habits going?')).toMatchObject({ key: 'habit_list' })
    expect(matchCommand('What\'s in the news?')).toMatchObject({ key: 'headlines' })
    expect(matchCommand('ask me if I want tea')).toBeNull()
  })
})

describe('the parts of a briefing', () => {
  it('keeps every part once, and new ones switched off at the end', () => {
    const full = fullBriefing([{ key: 'news', on: true }, { key: 'news', on: false }, { key: 'weather', on: true }])
    expect(full.slice(0, 2)).toEqual([{ key: 'news', on: true }, { key: 'weather', on: true }])
    expect(full).toHaveLength(8)
    expect(full.slice(2).every((p) => !p.on)).toBe(true)
  })
  it('takes the weekend list at weekends, when there is one', () => {
    const day = { briefingSameAllWeek: false, briefingWeekdays: fullBriefing([{ key: 'calendar', on: true }]), briefingWeekends: fullBriefing([{ key: 'news', on: true }, { key: 'weather', on: true }]) }
    expect(briefingFor(day, 3)).toEqual(['calendar'])
    expect(briefingFor(day, 6)).toEqual(['news', 'weather'])
    expect(briefingFor({ ...day, briefingSameAllWeek: true }, 0)).toEqual(['calendar'])
  })
  it('refuses a news address that is not on the web', () => {
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'nonsense']) expect(daySettings.safeParse({ ...defaultSettings.day, newsFeeds: [{ name: 'x', url }] }).success, url).toBe(false)
  })
})
