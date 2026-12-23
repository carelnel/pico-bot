import { describe, expect, it } from 'vitest'
import { matchCommand, recase, trySum, voiceCommands } from '../shared/commands'
import { defaultEffects, effectPresets, effectsOff, effectsSchema } from '../shared/effects'
import { framesToHex, hexToFrames, marqueeFrames, MARQUEE_MAX, numberFrame } from '../shared/marquee'
import { alertKinds, defaultSettings, deliveryFor, quirkList } from '../shared/settings'
import type { Settings } from '../shared/settings'
import { nextRepeat, parseWhen, spokenWhen } from '../shared/when'
import { chestWhen, expressionWhen, gestureWhen } from '../shared/usage'
import { chestKeys } from '../shared/chest'
import { expressionKeys, gestureKeys } from '../shared/face'
import { weatherEmoji } from '../shared/weather'
import { sunTimes } from '../shared/sun'
import { matchListItems } from '../server/utils/reminders'

// A Tuesday morning. Times here are wall-clock times, as the robot's owner would say them.
const now = new Date(2026, 11, 22, 9, 0, 0)
const at = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]

describe('times as people say them', () => {
  it('understands a delay', () => {
    const w = parseWhen('in ten minutes to check the oven', now)!
    expect(w.inSeconds).toBe(600)
    expect(at(w.at)).toEqual([2026, 12, 22, 9, 10])
    expect(w.rest).toContain('check the oven')
  })

  it('understands a day and a clock time', () => {
    const w = parseWhen('tomorrow at 3pm call mum', now)!
    expect(at(w.at)).toEqual([2026, 12, 23, 15, 0])
    expect(w.rest).toBe('call mum')
    expect(w.repeat).toBe('')
  })

  it('takes a bare hour as the next time the clock shows it', () => {
    expect(at(parseWhen('at 7', now)!.at)).toEqual([2026, 12, 22, 19, 0])
    expect(at(parseWhen('at 7am', now)!.at)).toEqual([2026, 12, 23, 7, 0])
  })

  it('understands repeats', () => {
    const w = parseWhen('every weekday at nine to stand up', new Date(2026, 11, 22, 9, 30))!
    expect(w.repeat).toBe('weekdays')
    expect(at(w.at)).toEqual([2026, 12, 23, 9, 0])
  })

  it('keeps "lunch" when it is the thing and not the time', () => {
    const w = parseWhen('lunch with Sam on Friday at 1pm', now)!
    expect(at(w.at)).toEqual([2026, 12, 25, 13, 0])
    expect(w.rest.toLowerCase()).toContain('lunch with sam')
  })

  it('has nothing to say about a sentence with no time in it', () => {
    expect(parseWhen('call mum', now)).toBeNull()
  })

  it('skips the weekend for a weekday repeat', () => {
    const friday = new Date(2026, 11, 25, 9, 0)
    expect(at(nextRepeat(friday, 'weekdays', new Date(2026, 11, 25, 9, 0, 1)))).toEqual([2026, 12, 28, 9, 0])
    expect(at(nextRepeat(friday, 'daily', new Date(2026, 11, 25, 9, 0, 1)))).toEqual([2026, 12, 26, 9, 0])
  })

  it('says a time back the way a person would', () => {
    expect(spokenWhen(new Date(2026, 11, 23, 15, 0), now)).toMatch(/tomorrow/)
    expect(spokenWhen(new Date(2026, 11, 22, 15, 0), now)).not.toMatch(/tomorrow/)
  })
})

describe('the new voice commands', () => {
  const match = (s: string) => matchCommand(s, 'Pico', [], now)

  it('sets a reminder with its words and its time', () => {
    const m = match('Remind me in ten minutes to check the oven')!
    expect(m.key).toBe('remind_set')
    expect(m.text).toBe('check the oven')
    expect(m.when?.inSeconds).toBe(600)
  })

  it('splits a list said with commas and "and"', () => {
    const m = match('add milk, eggs and bread to the shopping list')!
    expect(m.key).toBe('list_add')
    expect(m.list).toBe('shopping')
    expect(m.text?.split(/\s*[,|]\s*|\s+and\s+/).filter(Boolean)).toEqual(['milk', 'eggs', 'bread'])
  })

  it('names a timer', () => {
    const m = match('set a pasta timer for 10 minutes')!
    expect(m.key).toBe('timer_set')
    expect(m.seconds).toBe(600)
    expect(m.text).toBe('pasta')
  })

  it('knows the sound modes', () => {
    expect(match('mute')?.key).toBe('mute')
    expect(match('what mode are you in')?.key).toBe('mode_status')
    expect(match('back to normal')?.key).toBe('mode_normal')
    const dnd = match('do not disturb for an hour')!
    expect(dnd.key).toMatch(/^mode_dnd/)
    expect(dnd.seconds).toBe(3600)
  })

  it('keeps the capitals of a name in what it writes down', () => {
    const m = match('Put lunch with Sam in my calendar on Friday at 1pm')!
    expect(m.key).toBe('event_add')
    expect(m.text).toBe('lunch with Sam')
    expect(recase('lunch with sam', 'Put lunch with Sam in my calendar')).toBe('lunch with Sam')
  })

  it('remembers a note', () => {
    const m = match('remember that the spare key is in the blue pot')!
    expect(m.key).toBe('remember')
    expect(m.text).toContain('spare key is in the blue pot')
  })

  it('leaves ordinary chat to the AI', () => {
    expect(match('why is the sky blue')).toBeNull()
  })
})

describe('how an alert arrives', () => {
  const sound = (patch: Partial<Settings['sound']> = {}): Settings['sound'] => ({ ...structuredClone(defaultSettings.sound), ...patch })

  it('speaks everything in normal mode', () => {
    for (const k of alertKinds) expect(deliveryFor(sound(), k.key), k.key).toBe('speak')
  })

  it('only shows things when muted or in visual mode', () => {
    expect(deliveryFor(sound({ muted: true }), 'timer')).toBe('visual')
    expect(deliveryFor(sound({ mode: 'visual' }), 'reminder')).toBe('visual')
  })

  it('in do not disturb shows your own timers, holds reminders and skips the nice-to-haves', () => {
    const dnd = sound({ mode: 'dnd' })
    expect(deliveryFor(dnd, 'timer')).toBe('visual')
    expect(deliveryFor(dnd, 'reminder')).toBe('hold')
    expect(deliveryFor(dnd, 'chatter')).toBe('drop')
  })

  it('in soft mode speaks softly and only shows the small things', () => {
    expect(deliveryFor(sound({ mode: 'soft' }), 'alarm')).toBe('soft')
    expect(deliveryFor(sound({ mode: 'soft' }), 'chatter')).toBe('visual')
  })

  it('lets one kind be quieter than the mode, or off', () => {
    expect(deliveryFor(sound({ kinds: { weather: 'visual' } as never }), 'weather')).toBe('visual')
    expect(deliveryFor(sound({ kinds: { chatter: 'off' } as never }), 'chatter')).toBe('drop')
    // ...but never louder than do not disturb allows.
    expect(deliveryFor(sound({ mode: 'dnd', kinds: { reminder: 'speak' } as never }), 'reminder')).toBe('hold')
  })

  it('at night uses the quieter of the two modes', () => {
    const night = sound({ quietEnabled: true, quietMode: 'visual' })
    expect(deliveryFor(night, 'reminder', true)).toBe('visual')
    expect(deliveryFor(night, 'reminder', false)).toBe('speak')
    expect(deliveryFor(sound({ mode: 'dnd', quietEnabled: true, quietMode: 'soft' }), 'reminder', true)).toBe('hold')
  })
})

describe('words on the chest', () => {
  it('scrolls text as 8-row frames the firmware can read back', () => {
    const frames = marqueeFrames('Hi 42')
    expect(frames.length).toBeGreaterThan(8)
    for (const f of frames) expect(f).toHaveLength(8)
    expect(frames[0]!.every((b) => b === 0)).toBe(true)
    const hex = framesToHex(frames)
    expect(hex).toHaveLength(frames.length * 16)
    expect(hexToFrames(hex)).toEqual(frames)
  })

  it('cuts very long text short', () => {
    expect(marqueeFrames('x'.repeat(400)).length).toBeLessThanOrEqual(marqueeFrames('x'.repeat(MARQUEE_MAX)).length)
  })

  it('draws a two-digit number in one frame', () => {
    const f = numberFrame(25)
    expect(f).toHaveLength(8)
    expect(f.some((b) => b !== 0)).toBe(true)
    expect(numberFrame(7)).not.toEqual(f)
  })
})

describe('voice effects and quirks', () => {
  it('every preset is valid, and only Natural does nothing', () => {
    for (const p of effectPresets) {
      expect(effectsSchema.safeParse(p.effects).success, p.key).toBe(true)
      expect(effectsOff(p.effects), p.key).toBe(p.key === 'natural')
    }
    expect(effectsOff(defaultEffects)).toBe(true)
    expect(defaultSettings.voice.effects.preset).toBe('natural')
  })

  it('every quirk starts switched on and can be switched off', () => {
    expect(defaultSettings.quirks.enabled).toBe(true)
    expect(new Set(quirkList.map((q) => q.key)).size).toBe(quirkList.length)
  })
})

describe('everything it can show has a job', () => {
  it('every face, chest drawing and gesture says when it appears', () => {
    for (const k of expressionKeys) expect(expressionWhen[k], k).toBeTruthy()
    for (const k of chestKeys) expect(chestWhen[k], k).toBeTruthy()
    for (const k of gestureKeys) expect(gestureWhen[k], k).toBeTruthy()
  })

  it('every face and gesture is used by a command, a mood or an alert', async () => {
    const { readFileSync } = await import('node:fs')
    const source = ['shared/commands.ts', 'server/utils/quirks.ts', 'server/utils/notify.ts', 'server/utils/respond.ts', 'server/utils/day.ts', 'firmware/picobot.py'].map((f) => readFileSync(f, 'utf8')).join('\n')
    for (const k of [...expressionKeys, ...gestureKeys]) expect(source.includes(`'${k}'`), k).toBe(true)
    // The sky icons are chosen by the weather itself (the forecast's icon is the drawing's key).
    for (const k of chestKeys) expect(source.includes(`'${k}'`) || k in weatherEmoji || voiceCommands.some((c) => c.chest === k), k).toBe(true)
  })
})

describe('feelings, faces and sums by voice', () => {
  const match = (s: string) => matchCommand(s, 'Pico', [], now)

  it('takes offence and makes up', () => {
    expect(match('bad robot')?.key).toBe('insult')
    expect(match('sorry')?.key).toBe('sorry')
    expect(match('goodbye')?.key).toBe('goodbye')
  })

  it('pulls a face or draws on its chest when asked', () => {
    expect(match('show me your angry face')).toMatchObject({ key: 'show_face', target: 'angry' })
    expect(match('look surprised')).toMatchObject({ key: 'show_face', target: 'surprised' })
    expect(match('show me all your faces')).toMatchObject({ key: 'show_face', target: 'all' })
    expect(match('draw a heart')).toMatchObject({ key: 'show_chest', target: 'heart' })
    expect(match('show rain on your chest')).toMatchObject({ key: 'show_chest', target: 'rain' })
    // "be quiet" is still "never mind", not a face.
    expect(match('be quiet')?.key).toBe('stop')
  })

  it('counts and counts down', () => {
    expect(match('count to ten')).toMatchObject({ key: 'count', target: 'up', numbers: [10] })
    expect(match('count down from 5')).toMatchObject({ key: 'count', target: 'down', numbers: [5] })
  })

  it('counts the days to a date', () => {
    const at = (s: string) => match(s)?.when?.at
    expect(match('how many days until christmas')?.key).toBe('days_until')
    expect([at('how many days until christmas')!.getMonth(), at('how many days until christmas')!.getDate()]).toEqual([11, 25])
    expect([at('how many days until the 3rd of march')!.getFullYear(), at('how many days until the 3rd of march')!.getMonth()]).toEqual([2027, 2])
    expect(at('how long until friday')!.getDate()).toBe(25)
    // Timers and meetings keep their own answers.
    expect(match('how long until the timer goes off')?.key).toBe('timer_left')
    expect(match('when is my next meeting')?.key).toBe('next_event')
  })

  it('does sums', () => {
    expect(trySum('what\'s 12 times 9')).toBe(108)
    expect(trySum('what is 15 percent of 80')).toBe(12)
    expect(trySum('144 divided by 12')).toBe(12)
    expect(trySum('two plus two')).toBe(4)
    expect(trySum('what\'s a hundred and five plus seven')).toBe(112)
    expect(trySum('square root of 81')).toBe(9)
    expect(trySum('what is half of 90')).toBe(45)
    expect(trySum('tell me a joke')).toBeNull()
    expect(trySum('rock paper scissors')).toBeNull()
    expect(match('what\'s the time')?.key).toBe('time')
  })

  it('knows when the sun rises and sets', () => {
    const local = (d: Date | null, timeZone: string) => d?.toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' })
    const jhb = sunTimes(-26.2, 28.05, new Date('2026-12-22T08:00:00Z'))
    expect(local(jhb.sunrise, 'Africa/Johannesburg')).toMatch(/^05:1[0-4]$/)
    expect(local(jhb.sunset, 'Africa/Johannesburg')).toMatch(/^1[89]:(5[7-9]|0[0-2])$/)
    const london = sunTimes(51.5, -0.13, new Date('2026-06-21T12:00:00Z'))
    expect(local(london.sunrise, 'Europe/London')).toMatch(/^04:4[1-5]$/)
    expect(local(london.sunset, 'Europe/London')).toMatch(/^21:(1[9-9]|2[0-3])$/)
    // Polar night: no sunrise at all.
    expect(sunTimes(69.65, 18.96, new Date('2026-12-22T12:00:00Z'))).toMatchObject({ sunrise: null, daylightMinutes: 0 })
    expect(match('when is sunset')).toMatchObject({ key: 'sun', target: 'set' })
    expect(match('what time does the sun come up tomorrow')).toMatchObject({ key: 'sun', target: 'rise', text: 'tomorrow' })
    expect(match('how long is the day today')).toMatchObject({ key: 'sun', target: 'day' })
  })

  it('takes the right thing off a list', () => {
    const items = ['Renew the car licence', 'Fix the bike', 'Milk', 'Oat milk'].map((text) => ({ text }))
    const hit = (said: string) => matchListItems(items, said).map((i) => i.text)
    expect(hit('fix the bike')).toEqual(['Fix the bike'])
    expect(hit('milk')).toEqual(['Milk'])
    expect(hit('oat milk')).toEqual(['Oat milk'])
    expect(hit('the car licence')).toEqual(['Renew the car licence'])
    expect(hit('bike')).toEqual(['Fix the bike'])
    expect(hit('the')).toEqual([])
  })
})

describe('"today" and "tonight" with a time', () => {
  it('means the one still to come', () => {
    // Said at nine in the morning.
    expect(at(parseWhen('today at 8 call the bank', now)!.at)).toEqual([2026, 12, 22, 20, 0])
    expect(at(parseWhen('today at 3', now)!.at)).toEqual([2026, 12, 22, 15, 0])
    expect(at(parseWhen('today at 10', now)!.at)).toEqual([2026, 12, 22, 10, 0])
    expect(at(parseWhen('tonight at 8', now)!.at)).toEqual([2026, 12, 22, 20, 0])
    // Midnight tonight is the one coming, not the one that started today.
    expect(at(parseWhen('at midnight tonight', now)!.at)).toEqual([2026, 12, 23, 0, 0])
    // Said with am, it can only be tomorrow's.
    expect(at(parseWhen('today at 8 am', now)!.at)).toEqual([2026, 12, 23, 8, 0])
  })
})
