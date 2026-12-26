// What is understood of "cancel lunch with Sam", lists with names of your own, and sounds to sleep to.
import { describe, expect, it } from 'vitest'
import { movedTo, onlyWhen, pickEvents } from '../shared/events'
import { cleanListName, findList } from '../shared/lists'
import type { CommandMatch } from '../shared/commands'
import { understand } from '../shared/understand'
import { noiseMaker } from '../server/utils/noise'
import { noiseKeys } from '../shared/sounds'

// A Wednesday morning.
const now = new Date(2027, 0, 6, 9, 0)
const known = { lists: [{ id: 'own-1', name: 'packing' }, { id: 'own-2', name: 'gifts' }], events: ['Lunch with Sam', 'Dentist', 'Padel'] }
const hear = (text: string, extra: Record<string, unknown> = {}) => understand(text, { robotName: 'Pico', personalityNames: [], now, clock: now.getTime(), known, ...extra } as never)?.matches[0] as CommandMatch | undefined

const event = (title: string, day: number, hour: number, minutes = 60) => ({ title, start: new Date(2027, 0, day, hour), end: new Date(2027, 0, day, hour, minutes), allDay: false })
const diary = [event('Lunch with Sam', 7, 13), event('Dentist', 8, 10, 30), event('Team meeting', 6, 15), event('Lunch with Alex', 9, 12)]

describe('cancelling and moving', () => {
  const cancel = (text: string) => {
    const m = hear(text)
    expect(m?.key, text).toBe('event_cancel')
    return pickEvents(diary, m!, now).map((e) => e.title)
  }
  it('finds the event that is meant', () => {
    expect(cancel('cancel lunch with Sam')).toEqual(['Lunch with Sam'])
    expect(cancel('cancel my lunch on Saturday')).toEqual(['Lunch with Alex'])
    expect(cancel('take the dentist off my calendar')).toEqual(['Dentist'])
    expect(cancel('cancel my next meeting')).toEqual(['Team meeting'])
    // Two fit: the robot asks.
    expect(cancel('cancel lunch').sort()).toEqual(['Lunch with Alex', 'Lunch with Sam'])
    expect(cancel('cancel the haircut')).toEqual([])
  })
  const move = (text: string) => {
    const m = hear(text)
    expect(m?.key, text).toBe('event_move')
    const [hit] = pickEvents(diary, m!, now)
    return movedTo(hit!, m!)
  }
  it('works out when it will be', () => {
    // Only a time keeps the day, and "three" is the one in the afternoon.
    expect(move('move lunch with Sam to three').start).toEqual(new Date(2027, 0, 7, 15))
    // Only a day keeps the time and the length.
    expect(move('move the dentist to Monday')).toMatchObject({ start: new Date(2027, 0, 11, 10), end: new Date(2027, 0, 11, 10, 30) })
    expect(move('move the dentist to Monday at 2 pm').start).toEqual(new Date(2027, 0, 11, 14))
    expect(move('push my next meeting back half an hour').start).toEqual(new Date(2027, 0, 6, 15, 30))
    expect(move('bring lunch with Sam forward by an hour').start).toEqual(new Date(2027, 0, 7, 12))
  })
  it('leaves timers, music and other things alone', () => {
    for (const text of ['cancel the timer', 'cancel my alarm', 'stop the music', 'delete the packing list', 'move your arms', 'cancel the reminder about the oven', 'cancel']) expect(hear(text)?.key ?? '', text).not.toMatch(/^event_/)
  })
  it('reads a time that is all there is', () => {
    expect(onlyWhen('friday at ten', now)?.at).toEqual(new Date(2027, 0, 8, 10))
    expect(onlyWhen('the red one', now)).toBeNull()
  })
})

describe('lists with names of their own', () => {
  it('files things under the right one', () => {
    expect(hear('add socks to the packing list')).toMatchObject({ key: 'list_add', list: 'own-1', text: 'socks' })
    expect(hear('add a scarf for mum to the gift list')).toMatchObject({ key: 'list_add', list: 'own-2' })
    expect(hear('what\'s on the packing list')).toMatchObject({ key: 'list_read', list: 'own-1' })
    expect(hear('add milk to the shopping list')).toMatchObject({ key: 'list_add', list: 'shopping' })
  })
  it('starts, renames and removes them', () => {
    expect(hear('make a list called the butcher')).toMatchObject({ key: 'list_new', text: 'butcher' })
    expect(hear('add nails to the hardware list')).toMatchObject({ key: 'list_add', list: 'new:hardware' })
    expect(hear('rename the packing list to camping')).toMatchObject({ key: 'list_rename', list: 'own-1', text: 'camping' })
    expect(hear('delete the packing list')).toMatchObject({ key: 'list_delete', list: 'own-1' })
    expect(hear('delete the shopping list')?.key).not.toBe('list_delete')
  })
  it('knows a list by nearly its name', () => {
    expect(cleanListName('My new Packing list')).toBe('Packing')
    expect(findList('gift', known.lists)?.id).toBe('own-2')
    expect(findList('groceries')?.id).toBe('shopping')
    expect(findList('groceries', [{ id: 'own-3', name: 'groceries' }])?.id).toBe('own-3')
  })
})

describe('sleep and focus sounds', () => {
  it('knows what to play and for how long', () => {
    expect(hear('play the sound of the sea for an hour')).toMatchObject({ key: 'noise_play', target: 'sea', seconds: 3600 })
    expect(hear('fan noise')).toMatchObject({ key: 'noise_play', target: 'fan' })
    expect(hear('stop in 30 minutes')).toMatchObject({ key: 'music_timer', seconds: 1800 })
    expect(hear('turn the music off at eleven')).toMatchObject({ key: 'music_timer', seconds: 2 * 3600 })
    expect(hear('when does the music stop')).toMatchObject({ key: 'music_timer', target: 'left' })
    expect(hear('will it rain today')?.key).toBe('weather')
  })
  it('makes every sound loud enough to hear, without breaking up or a tone that hangs', () => {
    let seed = 1
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (const kind of noiseKeys) {
      const next = noiseMaker(kind, random)
      let square = 0
      let sum = 0
      let over = 0
      const n = 16000 * 12
      for (let i = 0; i < n; i++) {
        const v = next()
        square += v * v
        sum += v
        if (Math.abs(v) > 0.95) over++
      }
      const level = Math.sqrt(square / n)
      expect(level, kind).toBeGreaterThan(0.05)
      expect(level, kind).toBeLessThan(0.35)
      expect(Math.abs(sum / n), kind).toBeLessThan(0.01)
      expect(over / n, kind).toBeLessThan(0.001)
    }
  })
})
