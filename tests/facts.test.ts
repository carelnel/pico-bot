import { describe, expect, it } from 'vitest'
import { askedDates, dateIn, dateLabel, dateSentence, fallsIn, nextTime, topicOf, worthReminding } from '../shared/facts'
import { normalizeHeard } from '../shared/commands'

const now = new Date(2026, 11, 26, 9)
const at = (text: string) => {
  const d = dateIn(text, now)
  return d && [d.day, d.month, d.year, d.repeat]
}

describe('the date in a fact', () => {
  it.each([
    ['Zed\'s aunt\'s birthday is on the 14th of August.', [14, 8, null, 'yearly']],
    ['Zed\'s work anniversary is on the 3rd of August.', [3, 8, null, 'yearly']],
    ['Zed started working on the 3rd of August 2018.', [3, 8, 2018, 'past']],
    ['Anna was born on 3 May 1990', [3, 5, 1990, 'yearly']],
    ['Anna was born on March 3rd, 1990', [3, 3, 1990, 'yearly']],
    ['Sam\'s birthday is on the fourteenth of August', [14, 8, null, 'yearly']],
    ['The school play is on the 12th of March', [12, 3, 2027, 'once']],
    ['The boiler gets checked every year on the 4th of April', [4, 4, null, 'yearly']],
    ['We moved here on the 5th of May', [5, 5, null, 'past']],
    ['Zed is going to Japan in October 2027', [null, 10, 2027, 'once']],
    ['The plumber comes tomorrow', [27, 12, 2026, 'once']],
    ['The plumber comes on Tuesday', [29, 12, 2026, 'once']],
    ['The exam is on 2027-02-14', [14, 2, 2027, 'once']],
    ['The exam is on 25/2/2027', [25, 2, 2027, 'once']],
    ['Grandad died on the 9th of June 2019', [9, 6, 2019, 'past']],
    ['The leap party is on the 29th of February every year', [29, 2, null, 'yearly']],
  ])('%s', (text, want) => expect(at(text)).toEqual(want))

  it.each(['Zed prefers trains over planes', 'They may march 3 times', 'The exam is on 7/1/2027', 'The bins go out every Tuesday', 'His birthday is on the 31st of February', 'There are 12 marbles', 'Call 3 mayors'])('finds none in: %s', (text) => expect(at(text)).toBeNull())

  it('points at the words themselves', () => {
    const text = 'Anna\'s birthday is on the 14th of August.'
    const d = dateIn(text, now)!
    expect(text.slice(d.from, d.to)).toBe('the 14th of August')
  })

  it('knows which are worth bringing up', () => {
    const worth = (t: string) => worthReminding(t, dateIn(t, now))
    expect(worth('Anna\'s birthday is on the 14th of August')).toBe(true)
    expect(worth('The dentist is on the 12th of March')).toBe(true)
    expect(worth('Zed started working on the 3rd of August 2018')).toBe(false)
    expect(worth('Zed is on holiday in August')).toBe(false)
    expect(worth('Grandad died on the 9th of June 2019')).toBe(false)
  })

  it('comes round again', () => {
    expect(nextTime(dateIn('Bob\'s birthday is on the 26th of December', now), now)).toEqual(new Date(2026, 11, 26))
    expect(nextTime(dateIn('Bob\'s birthday is on the 25th of December', now), now)).toEqual(new Date(2027, 11, 25))
    expect(nextTime(dateIn('Bob\'s birthday is on the 29th of February', now), now)).toEqual(new Date(2027, 1, 28))
  })
})

describe('categories', () => {
  it.each([
    ['Zed\'s aunt\'s birthday is on the 14th of August.', 'dates'],
    ['Zed\'s cousin is called Anna', 'people'],
    ['Zed prefers trains over planes.', 'likes'],
    ['Zed started working on the 3rd of August 2018.', 'work'],
    ['The dentist is on the 12th of March', 'events'],
    ['Zed is planning a trip to Japan', 'events'],
    ['The spare key is under the blue pot', 'home'],
    ['Zed says the robot is a proper pirate now', 'other'],
  ])('%s: %s', (text, topic) => expect(topicOf(text, dateIn(text, now))).toBe(topic))
})

describe('saying it', () => {
  const zed = { owner: 'Zed', known: true }
  const say = (text: string, days: number, who = zed) => {
    const date = dateIn(text, now)!
    return dateSentence({ text, date, createdOn: now }, new Date(2027, date.month - 1, date.day!), days, who)
  }
  it('in whole sentences', () => {
    expect(say('Zed\'s aunt\'s birthday is on the 14th of August.', 7)).toBe('In one week, on the fourteenth of August, it\'s your aunt\'s birthday.')
    expect(say('My aunt\'s birthday is on the 14th of August.', 1)).toBe('Tomorrow is your aunt\'s birthday.')
    expect(say('Zed\'s aunt\'s birthday is on the 14th of August.', 0, { owner: 'Zed', known: false })).toBe('Today is Zed\'s aunt\'s birthday.')
    expect(say('Anna was born on 3 May 1990', 0)).toBe('Today is Anna\'s birthday. That makes thirty-seven.')
    expect(say('Zed got married on 3 May 2015', 1)).toBe('Tomorrow it\'s twelve years since Zed got married.')
    expect(say('The plumber comes on the 12th of March', 5)).toBe('In five days, on the twelfth of March: the plumber comes.')
    expect(say('Zed has a dentist appointment on the 12th of March at ten', 1)).toBe('Tomorrow: you have a dentist appointment at ten.')
  })
  it('names what it is about', () => {
    expect(dateLabel('The school play is on Friday', zed, now)).toEqual({ label: 'the school play', noun: true })
    expect(dateLabel('On the 5th of March the car goes in for a service', zed, now).label).toBe('the car goes in for a service')
  })
})

describe('asking about dates', () => {
  const ask = (heard: string) => {
    const a = askedDates(normalizeHeard(heard), now)
    const d = (x: Date) => `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`
    return a && [d(a.from), d(a.to), a.only ?? '']
  }
  it.each([
    ['Can you tell me what happens in August?', '2027-8-1', '2027-8-31', ''],
    ['No, no, no, just tell me what happens in August in general.', '2027-8-1', '2027-8-31', ''],
    ['What\'s happening on the 14th of August?', '2027-8-14', '2027-8-14', ''],
    ['Is there anything special on August 14th?', '2027-8-14', '2027-8-14', ''],
    ['Any birthdays in August?', '2027-8-1', '2027-8-31', 'birthday'],
    ['Whose birthday is in June?', '2027-6-1', '2027-6-30', 'birthday'],
    ['Whose birthday is next?', '2026-12-26', '2027-2-24', 'birthday'],
    ['Are there any birthdays coming up?', '2026-12-26', '2027-2-24', 'birthday'],
    ['What\'s coming up next month?', '2027-1-1', '2027-1-31', ''],
    ['What do I have next week?', '2026-12-28', '2027-1-3', ''],
    ['Which birthdays do you know?', '2026-12-26', '2027-12-25', 'birthday'],
    ['What happened on the 3rd of August?', '2027-8-3', '2027-8-3', ''],
  ])('%s', (heard, from, to, only) => expect(ask(heard)).toEqual([from, to, only]))
  it.each(['What happened in August 1969?', 'What is the weather in August?', 'What\'s next?', 'Who won the cup in August?', 'What is August?', 'What\'s the weather this week?', 'What time is it?', 'What\'s on today?', 'What is on?', 'What is the capital of France?'])('leaves alone: %s', (heard) => expect(ask(heard)).toBeNull())
  it('matches facts to days', () => {
    const august = askedDates('what happens in august', now)!
    expect(fallsIn(dateIn('Zed started working on the 3rd of August 2018', now)!, august)).toEqual(new Date(2027, 7, 3))
    expect(fallsIn(dateIn('Zed is on holiday in August', now)!, august)).toBeTruthy()
    expect(fallsIn(dateIn('Zed is off to Japan in October 2027', now)!, august)).toBeNull()
  })
})
