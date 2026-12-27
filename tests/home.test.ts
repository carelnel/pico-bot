import { describe, expect, it } from 'vitest'
import type { CommandMatch } from '../shared/commands'
import { buildHome, theDevice } from '../shared/home'
import type { KnownHome } from '../shared/home'
import { understand } from '../shared/understand'
import { home, rawHome } from './home'

const now = new Date(2026, 11, 26, 20, 0)
const hear = (text: string, h: KnownHome = home(), last: CommandMatch | null = null) =>
  understand(text, { robotName: 'Pico', now, clock: now.getTime(), last: last && { match: last, at: now.getTime() }, known: { home: h, places: { rooms: h.robotRooms ?? [], robots: [] } } })
/** "on kitchen_counter kitchen_ceiling": what it would do, in a line. */
const line = (m: CommandMatch | undefined): string => {
  if (!m?.home) return m?.key ?? 'nothing'
  const { do: d, ask, ids, value, colour, trouble, want, mode } = m.home
  return [trouble && `${trouble}:`, d ?? `is ${ask}`, value, colour, mode, want, '|', ...ids.map((i) => i.split('.')[1])].filter((x) => x !== undefined && x !== '').join(' ')
}
const all = (text: string, h?: KnownHome, last?: CommandMatch | null) => hear(text, h, last)?.matches.map(line).join(' + ') ?? 'nothing'

describe('what is taken from Home Assistant', () => {
  const { devices } = buildHome(rawHome)
  const get = (id: string) => devices.find((d) => d.id === id)
  it('takes the room from the thing itself or from the device it belongs to', () => {
    expect(get('light.kitchen_counter')?.area).toBe('kitchen')
    expect(get('switch.coffee')?.area).toBe('kitchen')
    expect(get('switch.geyser')?.area).toBeNull()
  })
  it('leaves out a device\'s own settings and sensors nobody asks about', () => {
    expect(get('switch.router_led')).toBeUndefined()
    expect(get('sensor.rssi')).toBeUndefined()
  })
  it('knows a wall switch with a light on it is a light', () => expect(get('switch.hall')?.kind).toBe('light'))
  it('is careful with whatever opens the house up, a gate on a plain switch too', () => {
    expect(devices.filter((d) => d.careful).map((d) => d.id).sort()).toEqual(['alarm_control_panel.house', 'cover.garage', 'lock.front', 'switch.gate'])
  })
})

describe('switching things', () => {
  it.each([
    // The room, unless one is called exactly that.
    ['Turn on the kitchen light', 'on | kitchen_ceiling kitchen_counter'],
    ['Turn the kitchen lights off', 'off | kitchen_ceiling kitchen_counter'],
    ['Hey Pico, could you please switch off the lights in the kitchen?', 'off | kitchen_ceiling kitchen_counter'],
    ['Turn off the kitchen', 'off | kitchen_ceiling kitchen_counter'],
    ['Kitchen lights on', 'on | kitchen_ceiling kitchen_counter'],
    ['Turn on the kitchen counter light', 'on | kitchen_counter'],
    ['Turn on the counter light in the kitchen', 'on | kitchen_counter'],
    ['Switch on the hall light', 'on | hall'],
    ['Turn on the reading light', 'on | reading'],
    ['Turn on grandma\'s lamp', 'on | reading'],
    ['Lounge lights off', 'off | living_room_lamp reading'],
    ['Turn off the main bedroom lights', 'off | bedside_left bedside_right'],
    ['Turn off the lights upstairs', 'off | bedside_left bedside_right'],
    ['Turn off the upstairs lights', 'off | bedside_left bedside_right'],
    ['Turn off all the lights', 'off | bedside_left bedside_right hall kitchen_ceiling kitchen_counter living_room_lamp reading'],
    ['Turn off all the lights except the bedroom', 'off | hall kitchen_ceiling kitchen_counter living_room_lamp reading'],
    ['Turn off the kitchen and bedroom lights', 'off | kitchen_ceiling kitchen_counter bedside_left bedside_right'],
    ['Turn on the coffee machine and the geyser', 'on | coffee geyser'],
    // Everything is not the fridge.
    ['Turn everything off', 'off | bedside_left bedside_right ceiling hall kitchen kitchen_ceiling kitchen_counter living_room_lamp reading tv'],
    ['Turn on the geyser', 'on | geyser'],
    ['Turn off the TV', 'off | tv'],
    ['Turn off the telly', 'off | tv'],
    ['Close the blinds', 'close | blinds'],
    ['Open the living room blinds', 'open | blinds'],
    ['Pull the blinds up', 'open | blinds'],
    ['Set the living room blinds to 50 percent', 'level 50 | blinds'],
    ['Close the living room blinds halfway', 'level 50 | blinds'],
    ['Switch the reading light on in the living room', 'on | reading'],
    ['Make it warmer in the bedroom', 'up | bedroom'],
    ['Dim the kitchen lights to 30%', 'level 30 | kitchen_ceiling kitchen_counter'],
    ['Set the kitchen counter to thirty percent', 'level 30 | kitchen_counter'],
    ['Dim the kitchen lights', 'down | kitchen_ceiling kitchen_counter'],
    ['Make the kitchen lights a bit brighter', 'up | kitchen_ceiling kitchen_counter'],
    ['Turn the kitchen counter light blue', 'colour blue | kitchen_counter'],
    ['Turn the kitchen counter light light blue', 'colour lightblue | kitchen_counter'],
    ['Set the kitchen counter to warm white', 'colour warm | kitchen_counter'],
    ['Set the bedroom heating to 21', 'temperature 21 | bedroom'],
    ['Set the heating to 21 degrees', 'temperature 21 | bedroom'],
    ['Set the bedroom to 19 degrees', 'temperature 19 | bedroom'],
    ['Make the bedroom warmer', 'up | bedroom'],
    ['Turn down the heating', 'down | bedroom'],
    ['Turn the TV down', 'down | tv'],
    ['Activate movie night', 'on | movie_night'],
    ['Turn on the movie night scene', 'on | movie_night'],
    ['Water the garden', 'nothing'],
    ['Run water the garden', 'on | watering'],
    ['Start the vacuum', 'start | dusty'],
    ['Send Dusty home', 'dock | dusty'],
    // Misheard.
    ['Turn on the kitchen count a light', 'on | kitchen_counter'],
    ['Turn on the kitchin lights', 'on | kitchen_ceiling kitchen_counter'],
    ['Turn on the geezer', 'on | geyser'],
    // Several things at once.
    ['Turn off the kitchen lights and set a timer for ten minutes', 'off | kitchen_ceiling kitchen_counter + timer_set'],
    ['Turn off the TV and turn on the reading light', 'off | tv + on | reading'],
  ])('%s', (said, want) => expect(all(said)).toBe(want))

  it('asks when several fit, and takes the answer', () => {
    const asked = hear('Turn on the bedside lamp')!.matches[0]!
    expect(line(asked)).toBe('which: on | bedside_left bedside_right')
    expect(all('the left one', home(), asked)).toBe('on | bedside_left')
    expect(all('right', home(), asked)).toBe('on | bedside_right')
    expect(all('the second one', home(), asked)).toBe('on | bedside_right')
    expect(all('both', home(), asked)).toBe('on | bedside_left bedside_right')
    expect(all('never mind', home(), asked)).toBe('stop')
  })
  it('asks for the room when it doesn\'t stand in one', () => {
    const asked = hear('Turn off the lights')!.matches[0]!
    expect(line(asked)).toMatch(/^where: off \|/)
    expect(all('the kitchen', home(), asked)).toBe('off | kitchen_ceiling kitchen_counter')
    expect(all('everywhere', home(), asked)).toBe('off | bedside_left bedside_right hall kitchen_ceiling kitchen_counter living_room_lamp reading')
  })
  it('takes its own room when it has one', () => {
    expect(all('Turn off the lights', home({}, 'Kitchen'))).toBe('off | kitchen_ceiling kitchen_counter')
    expect(all('Turn on the light', home({}, 'Lounge'))).toBe('on | living_room_lamp reading')
  })
  it('leaves the robot\'s own things alone', () => {
    for (const [said, key] of [['Turn on the light', 'lamp_on'], ['Lamp off', 'lamp_off'], ['Turn off the alarm', 'alarm_cancel'], ['Turn off the music', 'music_stop'], ['Turn it off', 'music_stop'], ['Turn the volume up', 'volume_up'], ['Dim the screen', 'dimmer'], ['Set the volume to 40', 'volume_set'], ['Go to sleep', 'sleep'], ['Lights out', 'sleep'], ['Start the stopwatch', 'stopwatch_start'], ['What\'s on today?', 'agenda_today'], ['How warm is it outside?', 'weather'], ['Set a timer for 5 minutes', 'timer_set']]) expect(all(said!), said).toBe(key)
    // A robot in the bedroom is what "dim the bedroom" is about; its lights have to be named.
    expect(all('Dim the bedroom', home({}, 'Bedroom', ['Bedroom']))).toBe('room_do')
    expect(all('Dim the bedroom lights', home({}, 'Bedroom', ['Bedroom']))).toBe('down | bedside_left bedside_right')
    expect(all('Dim the bedroom')).toBe('down | bedside_left bedside_right')
  })
  it('doesn\'t touch what it may not', () => {
    expect(all('Unlock the front door')).toBe('denied: unlock | front')
    expect(all('Open the garage door')).toBe('denied: open | garage')
    expect(all('Turn on the driveway gate')).toBe('denied: on | gate')
    expect(all('Disarm the alarm')).toBe('denied: disarm | house')
    expect(all('Unlock the front door', home({ 'lock.front': true }))).toBe('unlock | front')
    expect(all('Arm the house alarm in away mode', home({ 'alarm_control_panel.house': true }))).toBe('arm away | house')
    // Never on something that only sounds like it.
    expect(all('Unlock the fronk door', home({ 'lock.front': true }))).not.toContain('front')
    expect(all('Turn on the geyser', home({ 'switch.geyser': false }))).toBe('denied: on | geyser')
    expect(all('Turn off the kitchen lights', home({ 'light.kitchen_counter': false }))).toBe('off | kitchen_ceiling')
    // "All the blinds" is not the garage.
    expect(all('Open all the blinds', home({ 'cover.garage': true }))).toBe('open | blinds')
  })
  it('won\'t switch something on for a while, since it can\'t switch it off again', () => {
    expect(all('Turn on the geyser for ten minutes')).toBe('later: on | geyser')
    expect(all('Turn off the kitchen lights in half an hour')).toBe('later: off | kitchen_ceiling kitchen_counter')
    expect(all('Turn off the geyser at eleven')).toBe('later: off | geyser')
  })
  it('says so when nothing has that name', () => {
    expect(all('Turn on the disco ball')).toBe('unknown: on |')
    expect(all('What is the capital of France?')).toBe('nothing')
  })
  it('knows nothing of a house without Home Assistant', () => {
    expect(understand('Turn on the kitchen lights', { robotName: 'Pico', now })).toBeNull()
  })
})

describe('carrying on', () => {
  const lights = hear('Turn on the kitchen lights')!.matches[0]!
  it.each([
    ['Turn them off again', 'off | kitchen_ceiling kitchen_counter'],
    ['Off again', 'off | kitchen_ceiling kitchen_counter'],
    ['Undo that', 'off | kitchen_ceiling kitchen_counter'],
    ['A bit brighter', 'up | kitchen_ceiling kitchen_counter'],
    ['Too bright', 'down | kitchen_ceiling kitchen_counter'],
    ['Make them 20 percent', 'level 20 | kitchen_ceiling kitchen_counter'],
    ['20 percent', 'level 20 | kitchen_ceiling kitchen_counter'],
    ['Make it blue', 'colour blue | kitchen_ceiling kitchen_counter'],
    ['And the bedroom', 'on | bedside_left bedside_right'],
    ['What about the hall light?', 'on | hall'],
    ['Are they on?', 'nothing'],
    ['Tell me a joke', 'joke'],
    ['What time is it?', 'time'],
  ])('%s', (said, want) => expect(all(said, home(), lights)).toBe(want))
  it('goes from a question to doing something about it', () => {
    const asked = hear('Is the geyser on?')!.matches[0]!
    expect(line(asked)).toBe('is on | geyser')
    expect(all('Turn it off', home(), asked)).toBe('off | geyser')
    const warm = hear('How warm is the bedroom?')!.matches[0]!
    expect(line(warm)).toBe('is value | bedroom_temperature')
  })
})

describe('asking about things', () => {
  it.each([
    ['Is the garage door open?', 'is open | garage'],
    ['Is the front door locked?', 'is locked | front'],
    ['Is the front door open?', 'is open | front'],
    ['Did I lock the front door?', 'is locked | front'],
    ['Did I leave the kitchen lights on?', 'is on | kitchen_ceiling kitchen_counter'],
    ['Are the kitchen lights on?', 'is on | kitchen_ceiling kitchen_counter'],
    ['Which lights are on?', 'is on list | bedside_left bedside_right hall kitchen_ceiling kitchen_counter living_room_lamp reading'],
    ['What lights are on in the kitchen?', 'is on list | kitchen_ceiling kitchen_counter'],
    ['Are any windows open?', 'is open any | kitchen_window'],
    ['Is the kitchen window open?', 'is open | kitchen_window'],
    ['What\'s the temperature in the bedroom?', 'is value | bedroom_temperature'],
    ['How warm is it in the bedroom?', 'is value | bedroom_temperature'],
    ['What\'s the geyser power?', 'is value | geyser_power'],
    ['How much power is the geyser using?', 'is value | geyser_power'],
    ['Is everything locked?', 'is locked all | front'],
  ])('%s', (said, want) => expect(all(said)).toBe(want))
})

it('calls a device the way people do', () => {
  expect(['Kitchen counter', 'TV', 'Sam\'s lamp', 'The big one', 'Office RGBW Lights'].map(theDevice)).toEqual(['the kitchen counter', 'the TV', 'Sam\'s lamp', 'the big one', 'the office RGBW lights'])
})
