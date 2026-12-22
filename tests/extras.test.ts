import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chestAnimations } from '../shared/chest'
import { matchCommand, numberIn } from '../shared/commands'
import { cityZones, moonOn, quiz, riddles, seasonal, stories, tryConvert } from '../shared/extras'
import { commandSchema } from '../shared/protocol'
import { alarmTuneKeys, defaultSettings, ownCommandSchema, settingsSchema } from '../shared/settings'
import { releases } from '../shared/whatsnew'

const m = (text: string) => matchCommand(text, 'Pico', ['Pico', 'Grumble'], new Date(2026, 11, 22, 10, 0))
const numberOf = numberIn

describe('handy answers', () => {
  it('converts everyday units', () => {
    const c = tryConvert('how many grams is two pounds', numberOf)
    expect(c?.to).toMatch(/gram/)
    expect(Math.round(c!.result)).toBe(907)
    expect(Math.round(tryConvert('what is 100 fahrenheit in celsius', numberOf)!.result)).toBe(38)
    expect(tryConvert('what is the weather', numberOf)).toBeNull()
  })

  it('knows the moon', () => {
    // 24 December 2026 is a full moon.
    const moon = moonOn(new Date(Date.UTC(2026, 11, 24, 2)))
    expect(moon.lit).toBeGreaterThan(97)
    expect(moon.phase).toMatch(/full/i)
    expect(moonOn(new Date(Date.UTC(2026, 11, 9, 2))).lit).toBeLessThan(5)
  })

  it('has a time zone for every city it knows', () => {
    for (const [city, zone] of Object.entries(cityZones)) expect(() => new Intl.DateTimeFormat('en', { timeZone: zone }), city).not.toThrow()
  })

  it('matches the new things to say', () => {
    expect(m('What time is it in Tokyo?')?.key).toBe('time_in')
    expect(m('how many cups in a litre')?.key).toBe('convert')
    expect(m('what phase is the moon')?.key).toBe('moon')
    expect(m('do I need an umbrella')?.key).toBe('umbrella')
    expect(m('how do you spell rhythm')?.key).toBe('spell')
    expect(m('choose between pizza and pasta')?.key).toBe('choose')
    expect(m('let\'s play guess the number')?.key).toBe('guess_start')
    expect(m('quiz me')?.key).toBe('quiz_start')
    expect(m('tell me a riddle')?.key).toBe('riddle')
    expect(m('tell me a story')?.key).toBe('story')
    expect(m('I drank a glass of water')?.key).toBe('water_add')
  })

  it('tells music from singing', () => {
    expect(m('play some music')?.key).toBe('music_play')
    expect(m('play my road trip playlist')?.key).toBe('music_play')
    expect(m('next song')?.key).toBe('music_next')
    expect(m('what song is this')?.key).toBe('music_what')
    expect(m('stop the music')?.key).toBe('music_stop')
    expect(m('sing a song')?.key).toBe('sing')
  })

  it('has games worth playing', () => {
    expect(quiz.length).toBeGreaterThanOrEqual(20)
    for (const q of quiz) expect(new Set(q.options).size, q.ask).toBe(3)
    for (const r of riddles) expect(r.accept.length, r.ask).toBeGreaterThan(0)
    for (const s of stories) expect(s.text.split(/[.!?]/).length, s.title).toBeGreaterThan(4)
  })
})

describe('the time of year', () => {
  it('decorates for the days that matter', () => {
    expect(seasonal(new Date(2026, 11, 25))?.today).toBe(true)
    expect(seasonal(new Date(2026, 11, 10))?.drawings).toContain('tree')
    expect(seasonal(new Date(2026, 9, 31))?.drawings).toContain('pumpkin')
    expect(seasonal(new Date(2027, 0, 1))?.drawings).toContain('firework')
    expect(seasonal(new Date(2026, 5, 15))).toBeNull()
  })

  it('only uses drawings that exist', () => {
    const keys = chestAnimations.map((a) => a.key)
    for (const day of [new Date(2026, 11, 25), new Date(2026, 11, 10), new Date(2026, 9, 31), new Date(2027, 0, 1), new Date(2026, 1, 14)]) {
      for (const d of seasonal(day)!.drawings) expect(keys, d).toContain(d)
    }
  })

  it('draws every chest picture on an 8 by 8 grid', () => {
    for (const a of chestAnimations) for (const f of a.frames) {
      expect(f.length, a.key).toBe(8)
      for (const row of f) expect(row, a.key).toMatch(/^[.#]{8}$/)
    }
  })
})

describe('settings and commands added in 0.8', () => {
  it('has defaults that are valid', () => {
    expect(settingsSchema.safeParse(defaultSettings).success).toBe(true)
    expect(alarmTuneKeys).toContain(defaultSettings.sound.alarmTune)
  })

  it('checks a command of your own', () => {
    const base = { id: 'a1', phrases: ['movie time'], reply: 'Enjoy!', expression: 'happy', chest: 'star', gesture: 'none', url: '', method: 'GET', body: '', failed: '' }
    expect(ownCommandSchema.safeParse(base).success).toBe(true)
    expect(ownCommandSchema.safeParse({ ...base, url: 'http://homeassistant.local:8123/api/webhook/x' }).success).toBe(true)
    expect(ownCommandSchema.safeParse({ ...base, url: 'javascript:alert(1)' }).success).toBe(false)
    expect(ownCommandSchema.safeParse({ ...base, phrases: [] }).success).toBe(false)
  })

  it('accepts the robot commands 0.8 added', () => {
    expect(commandSchema.safeParse({ type: 'wifi', ssid: 'Office', password: 'secret123' }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'music', path: '/api/device/music/radio?station=0', title: 'Groove Salad' }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'music', path: 'http://elsewhere.example/x.mp3' }).success).toBe(false)
    expect(commandSchema.safeParse({ type: 'update', files: ['picobot.py'], version: '0.8.0' }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'selftest' }).success).toBe(true)
  })

  it('says what is new in the version it is', () => {
    const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
    expect(releases[0]!.version).toBe(version)
  })
})
