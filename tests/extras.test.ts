import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chestAnimations } from '../shared/chest'
import { matchCommand, numberIn, voiceCommands } from '../shared/commands'
import { cityZones, moonOn, quiz, riddles, seasonal, stories, tryConvert } from '../shared/extras'
import { boards, firmwareRequest, usedPins } from '../shared/boards'
import { commandSchema, deviceReportSchema, heartbeatSchema } from '../shared/protocol'
import { badgeList, earned } from '../shared/badges'
import { alarmTuneKeys, defaultSettings, hookEvents, ownCommandSchema, settingsSchema } from '../shared/settings'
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

  it('knows the presence sensor and the knob', () => {
    expect(m('Can you see me?')?.key).toBe('presence')
    expect(m('Is anyone there?')?.key).toBe('presence')
    expect(m('See you later')?.key).not.toBe('presence')
    expect(commandSchema.safeParse({ type: 'parts', presence_pin: 1, enc_clk: 6, enc_dt: 47, enc_sw: 2 }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'parts', presence_pin: 99 }).success).toBe(false)
    expect(heartbeatSchema.safeParse({ state: { present: false }, events: [{ type: 'volume', detail: '55,0' }, { type: 'presence', detail: '1' }] }).success).toBe(true)
    // A build form saved before 0.9 has neither part: both default to "not fitted".
    const old = firmwareRequest.parse({ board: 'firebeetle2_s3', robotName: 'Pico', wifiSsid: '', wifiPassword: '', serverUrl: 'http://10.0.0.5:8095', matrix: 'max7219', audio: true, servos: false, touch: 'none', pins: {} })
    expect([old.presence, old.knob]).toEqual([false, false])
  })

  it('gives the new parts pins of their own on every board', () => {
    for (const b of boards) {
      const mine = ['presence_pin', 'enc_clk', 'enc_dt', 'enc_sw'].map((k) => b.pins[k])
      expect(mine.every((n) => typeof n === 'number' && n >= 0), b.key).toBe(true)
      // Clear of the screen, chest, microphone, speaker and each other. (On the FireBeetle the sensor
      // sits where a touch pad would go: the Build page warns when both are ticked.)
      const core = Object.entries(b.pins).filter(([k]) => /^(lcd_|mx_|mic_|amp_)/.test(k)).map(([, n]) => n)
      expect(mine.filter((n) => core.includes(n!)), b.key).toEqual([])
      expect(new Set(mine).size, b.key).toBe(4)
      expect(usedPins({ matrix: 'max7219', audio: true, servos: false, touch: 'none', presence: true, knob: true }).filter((p) => /presence|enc_/.test(p.key)).length).toBe(4)
    }
  })

  it('understands the 0.10 commands', () => {
    expect(m('Guard my desk')?.key).toBe('guard_start')
    expect(m('Stand down')?.key).toBe('guard_stop')
    expect(m('Lamp on')?.key).toBe('lamp_on')
    expect(m('Turn the lamp off')?.key).toBe('lamp_off')
    expect(m('How much have we talked today?')?.key).toBe('stats')
    expect(m('Run a check-up')?.key).toBe('health')
    expect(m('How is your Wi-Fi?')?.key).toBe('health')
    expect(m('Are you up to date?')?.key).toBe('version')
    expect(m('Update yourself')?.key).toBe('update_self')
    const back = m('Remind me to call the bank when I\'m back')
    expect([back?.key, back?.text]).toEqual(['remind_back', 'call the bank'])
    expect(m('When I get back, remind me to water the plants')).toMatchObject({ key: 'remind_back', text: 'water the plants' })
    // Ordinary reminders, timers and lights are left alone.
    expect(m('Remind me to call the bank at three')?.key).toBe('remind_set')
    expect(m('How are you?')?.key).toBe('how_are_you')
    expect(m('Brighter')?.key).toBe('brighter')
    // Every example on the cheat sheet reaches its own command.
    for (const key of ['guard_start', 'guard_stop', 'remind_back', 'lamp_on', 'lamp_off', 'stats', 'health', 'version', 'update_self']) {
      for (const example of voiceCommands.find((c) => c.key === key)!.examples) expect(m(example)?.key, example).toBe(key)
    }
  })

  it('carries the diagnostics a 0.10 robot sends', () => {
    expect(heartbeatSchema.safeParse({ state: { storageFree: 1_400_000, storageTotal: 2_000_000, memoryTotal: 8_000_000, temp: 41.5, resetCause: 'watchdog', lag: 180 }, events: [{ type: 'log', detail: 'Wi-Fi dropped and was joined again|' }] }).success).toBe(true)
    expect(deviceReportSchema.safeParse({ kind: 'crash', text: 'Traceback...' }).success).toBe(true)
    expect(deviceReportSchema.safeParse({ kind: 'files', free: 1, total: 2, files: [['main.py', 3000]] }).success).toBe(true)
    expect(deviceReportSchema.safeParse({ kind: 'progress', step: 3, total: 21 }).success).toBe(true)
    expect(deviceReportSchema.safeParse({ kind: 'shell', text: 'rm -rf' }).success).toBe(false)
    // Only its own logs can be deleted, and a file name can't climb out of its folder.
    expect(commandSchema.safeParse({ type: 'remove', name: 'error.log' }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'remove', name: 'main.py' }).success).toBe(false)
    expect(commandSchema.safeParse({ type: 'read', name: '../secret' }).success).toBe(false)
  })

  it('gives every badge a goal that can be reached, and earns the first one at the first conversation', () => {
    const none = { sum: {}, streak: 0, longest: 0, days: 0, best: { day: '', talks: 0 }, night: 0, early: 0 }
    expect(badgeList.filter((b) => earned(b, none))).toEqual([])
    expect(new Set(badgeList.map((b) => b.key)).size).toBe(badgeList.length)
    for (const b of badgeList) expect(b.goal, b.key).toBeGreaterThan(0)
    expect(badgeList.filter((b) => earned(b, { ...none, sum: { talks: 1 } })).map((b) => b.key)).toEqual(['first_words'])
  })

  it('has valid defaults for the 0.10 settings, and names every webhook event once', () => {
    expect(settingsSchema.shape.system.safeParse(defaultSettings.system).success).toBe(true)
    expect(settingsSchema.shape.hooks.safeParse(defaultSettings.hooks).success).toBe(true)
    const keys = hookEvents.map((e) => e.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const k of defaultSettings.hooks.events) expect(keys).toContain(k)
  })

  it('says what is new in the version it is', () => {
    const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
    expect(releases[0]!.version).toBe(version)
  })
})
