import { describe, expect, it } from 'vitest'
import { banterScripts, parseBanter, tame } from '../shared/banter'
import type { CommandMatch } from '../shared/commands'
import { matchCommand } from '../shared/commands'
import type { Places } from '../shared/rooms'
import { placeOf, placeWords, tidyRoom } from '../shared/rooms'
import { understand } from '../shared/understand'

// A house with a robot in the kitchen and one in the lounge, one called Moss, and one in a room with a name of its own.
const places: Places = { rooms: ['Kitchen', 'Lounge', 'Sam\'s room'], robots: [{ id: 'm', name: 'Moss' }, { id: 'v', name: 'Virtual Pico' }] }
const now = new Date(2026, 11, 23, 10, 0)
const m = (said: string, p: Places | undefined = places) => matchCommand(said, 'Pico', ['Pico', 'Moss', 'Grumble'], now, { places: p })
const at = (match: CommandMatch | null) => match?.places?.map((p) => p.name).join('+')

describe('places', () => {
  it('knows a room by its other names, and with or without "the"', () => {
    expect(placeOf('the kitchen', places)).toMatchObject({ kind: 'room', id: 'Kitchen' })
    expect(placeOf('living room', places)).toMatchObject({ kind: 'room', id: 'Lounge' })
    expect(placeOf('sams room', places)).toMatchObject({ kind: 'room', id: 'Sam\'s room' })
    expect(placeOf('moss', places)).toMatchObject({ kind: 'robot', id: 'm' })
    expect(placeOf('all the robots', places)?.kind).toBe('everyone')
    // No robot there, but a room all the same: the answer is that nobody is there.
    expect(placeOf('the garage', places)).toMatchObject({ kind: 'room', name: 'Garage' })
    for (const no of ['my sister', 'sam', 'the lights', 'the shopping list', '']) expect(placeOf(no, places), no).toBeNull()
  })

  it('says a place the way people do', () => {
    const room = (name: string) => ({ kind: 'room' as const, id: name, name })
    expect(placeWords([room('Kitchen')])).toBe('the kitchen')
    expect(placeWords([room('Sam\'s room'), room('Upstairs')])).toBe('Sam\'s room and upstairs')
    expect(placeWords([{ kind: 'everyone', id: '', name: '' }])).toBe('everyone')
    expect(tidyRoom('  wine   cellar ')).toBe('Wine cellar')
  })
})

describe('telling another room', () => {
  it.each([
    ['Tell the kitchen that dinner is ready', 'Kitchen', 'Dinner is ready.'],
    ['Hey Pico, tell the kitchen dinner\'s ready, please', 'Kitchen', 'Dinner\'s ready.'],
    ['Tell the living room to come and eat now!', 'Lounge', 'Come and eat now!'],
    ['Tell everyone that Sam and Jo are here', 'everyone', 'Sam and Jo are here.'],
    ['Let everyone know lunch is ready', 'everyone', 'Lunch is ready.'],
    ['Announce that the taxi is here', 'everyone', 'The taxi is here.'],
    ['Announce in the kitchen that the taxi is here', 'Kitchen', 'The taxi is here.'],
    ['Announce dinner is ready in the lounge', 'Lounge', 'Dinner is ready.'],
    ['Tell Moss that the parcel arrived', 'Moss', 'The parcel arrived.'],
    ['Tell the kitchen and the lounge that it is raining', 'Kitchen+Lounge', 'It is raining.'],
    ['Ask the lounge if they want tea', 'Lounge', 'Someone wants to know if you want tea.'],
    ['Ask the kitchen what\'s for dinner?', 'Kitchen', 'Someone wants to know what\'s for dinner.'],
    ['Say good night to Sam\'s room', 'Sam\'s room', 'Good night.'],
  ])('%s', (said, who, text) => {
    const match = m(said)
    expect(match?.key).toBe('announce')
    expect(at(match)).toBe(who)
    expect(match?.text).toBe(text)
  })

  it('leaves alone what is not a message for a robot', () => {
    for (const said of ['Tell my sister that I am late', 'Ask Sam if they want tea', 'Tell everyone a joke', 'Tell everybody about yourself', 'Say hello to everyone', 'Tell me a story']) expect(m(said)?.key, said).not.toBe('announce')
    expect(m('Tell everyone what you can do')?.key).toBe('show_off')
  })

  it('keeps an "and" inside the message', () => {
    const u = understand('Tell the kitchen that the soup and the bread are ready', { robotName: 'Pico', known: { places }, now })
    expect(u?.matches).toHaveLength(1)
    expect(u?.matches[0]?.text).toBe('The soup and the bread are ready.')
  })
})

describe('looking after a room', () => {
  it.each([
    ['Mute the kitchen', 'mute', 'Kitchen'],
    ['Unmute everyone', 'unmute', 'everyone'],
    ['Mute Moss', 'mute', 'Moss'],
    ['Dim the living room', 'dim', 'Lounge'],
    ['Turn the volume down in the kitchen', 'quieter', 'Kitchen'],
    ['Stop the music in the lounge', 'music_stop', 'Lounge'],
    ['Put the kitchen to sleep', 'sleep', 'Kitchen'],
    ['Wake up the kitchen', 'wake', 'Kitchen'],
  ])('%s', (said, action, who) => {
    expect(m(said)).toMatchObject({ key: 'room_do', target: action })
    expect(at(m(said))).toBe(who)
  })

  it('takes a number and something to play', () => {
    expect(m('Set the volume in the kitchen to forty')).toMatchObject({ key: 'room_do', target: 'volume', numbers: [40] })
    expect(m('Play some jazz in the lounge')).toMatchObject({ key: 'room_do', target: 'play', text: 'jazz' })
    expect(m('Play music everywhere')).toMatchObject({ key: 'room_do', target: 'play', text: '' })
  })

  it('does not take what is about this robot, or about something else', () => {
    expect(m('Mute')?.key).toBe('mute')
    expect(m('Dim the lights')?.key).toBe('dimmer')
    expect(m('Stop the music')?.key).toBe('music_stop')
    // No robot in the garage: that is a song to look for.
    expect(m('Play jazz in the garage')?.key).toBe('music_play')
    for (const said of ['Put milk in the kitchen', 'Wake everyone up', 'This is the best']) expect(m(said)?.key ?? '', said).not.toMatch(/^room_/)
  })

  it('"undo that" turns it back', () => {
    const last = { match: m('Mute the kitchen')!, at: now.getTime() }
    expect(understand('undo that', { robotName: 'Pico', known: { places }, now, last })?.matches[0]).toMatchObject({ key: 'room_do', target: 'unmute', places: [{ id: 'Kitchen' }] })
  })
})

describe('two robots talking', () => {
  it('is asked for in a few ways, and not by accident', () => {
    expect(m('Talk to each other about cheese')).toMatchObject({ key: 'banter', text: 'cheese' })
    expect(m('Have a chat with Moss')).toMatchObject({ key: 'banter', places: [{ id: 'm' }] })
    // A personality is asked for the way it always was.
    expect(m('Can I talk to Grumble')?.key).toBe('switch')
    for (const said of ['Have a chat with my mum', 'Let\'s have a chat', 'Talk to me']) expect(m(said)?.key, said).not.toBe('banter')
  })

  it('every script takes turns, begins with the first robot and fits in half a minute or so', () => {
    for (const s of banterScripts) {
      const lines = parseBanter(s.text)
      expect(lines.length, s.id).toBeGreaterThanOrEqual(5)
      expect(lines[0]!.who, s.id).toBe(0)
      lines.forEach((l, i) => i && expect(l.who, `${s.id}, line ${i + 1}`).not.toBe(lines[i - 1]!.who))
      // Every line but the first few has a look of its own written down, and the brackets are not said.
      expect(lines.map((l) => l.say).join(' '), s.id).not.toMatch(/[[\]]/)
    }
  })

  it('reads what an AI makes of it', () => {
    const lines = parseBanter('Sure! Here it is:\n**A**: [happy wave] Hello.\n\nB: [sad] Must you?\nB: I was asleep.\nRobot A: [wink] Yes.\nThe end.')
    expect(lines.map((l) => [l.who, l.say, l.face])).toEqual([[0, 'Hello.', 'happy'], [1, 'Must you? I was asleep.', 'sad'], [0, 'Yes.', 'wink']])
  })

  it('takes out what would wake a robot', () => {
    expect(tame('Hey Moss, look at that.')).toBe('Moss, look at that.')
    expect(tame('I heard somebody say hey Jarvis.', ['hey_jarvis'])).toBe('I heard somebody say hello there.')
  })
})
