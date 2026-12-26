import { describe, expect, it } from 'vitest'
import { board, boardName, boards, firmwareRequest, pinDefs, pinName, usedPins } from '../shared/boards'
import type { FittedParts } from '../shared/boards'
import { chestAnimations, frameBytes } from '../shared/chest'
import { expressionKeys, gestureKeys } from '../shared/face'
import { defaultSettings, motionSettings } from '../shared/settings'
import { commandSchema, heartbeatSchema } from '../shared/protocol'

describe('chest animations', () => {
  it('every frame is 8 rows of 8 dots', () => {
    for (const a of chestAnimations) {
      expect(a.frames.length, a.key).toBeGreaterThan(0)
      for (const f of a.frames) {
        expect(f, a.key).toHaveLength(8)
        for (const row of f) expect(row, a.key).toHaveLength(8)
      }
    }
  })

  it('has the animations from the design', () => {
    const keys = chestAnimations.map((a) => a.key)
    for (const k of ['heartbeat', 'listening', 'speaking', 'thinking', 'notification', 'wifi', 'sleeping', 'warning', 'happy']) expect(keys).toContain(k)
  })

  it('packs a frame into one byte per row, leftmost dot first', () => {
    const frame = ['#.......', '.......#', '########', '........', '........', '........', '........', '........']
    expect(frameBytes(frame).slice(0, 3)).toEqual([0x80, 0x01, 0xff])
  })
})

describe('faces', () => {
  it('has the expressions from the design', () => {
    for (const k of ['neutral', 'happy', 'sad', 'angry', 'surprised', 'sleepy', 'thinking', 'listening']) expect(expressionKeys).toContain(k)
  })
})

describe('protocol', () => {
  it('accepts a first heartbeat without a config version', () => {
    const r = heartbeatSchema.safeParse({ state: { expression: 'neutral' }, configVersion: null, done: [], events: [] })
    expect(r.success).toBe(true)
  })

  it('rejects unknown commands', () => {
    expect(commandSchema.safeParse({ type: 'explode' }).success).toBe(false)
    expect(commandSchema.safeParse({ type: 'expression', name: 'happy' }).success).toBe(true)
  })
})

describe('arms only, no head servo', () => {
  it('has no wire, gesture or setting for a head or neck servo', () => {
    for (const b of boards) expect(Object.keys(b.pins).filter((k) => k.startsWith('servo_')).sort(), b.key).toEqual(['servo_left', 'servo_right'])
    expect(pinDefs.map((p) => p.key)).not.toContain('servo_neck')
    for (const g of ['shake', 'look_left', 'look_right']) expect(gestureKeys).not.toContain(g)
    expect(Object.keys(defaultSettings.motion).filter((k) => k.startsWith('neck'))).toEqual([])
  })

  it('drops the neck settings saved by an older version', () => {
    const r = motionSettings.parse({ gestureWithMood: false, talkWithArms: true, neckCenter: 90, neckRange: 35, armRest: 25, armUp: 100 })
    expect(r).toEqual({ gestureWithMood: false, talkWithArms: true, armRest: 25, armUp: 100 })
  })

  it('moves only the arms', () => {
    expect(commandSchema.safeParse({ type: 'servo', left: 40 }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'gesture', name: 'shake' }).success).toBe(false)
  })
})

describe('boards', () => {
  const combos: FittedParts[] = []
  for (const matrix of ['max7219', 'ws2812', 'none'] as const)
    for (const audio of [true, false])
      for (const servos of [true, false])
        for (const touch of ['none', 'pad', 'cst816s'] as const) combos.push({ matrix, audio, servos, touch })

  it('never puts two fitted parts on one pin', () => {
    for (const b of boards) {
      for (const parts of combos) {
        const pins = usedPins(parts).map((p) => b.pins[p.key]!).filter((n) => n >= 0)
        expect(new Set(pins).size, `${b.key} ${JSON.stringify(parts)}`).toBe(pins.length)
      }
    }
  })

  it('has a pin for every wire, and the firmware request accepts every board', () => {
    for (const b of boards) {
      for (const p of pinDefs) expect(b.pins[p.key], `${b.key} ${p.key}`).toBeTypeOf('number')
      expect(firmwareRequest.shape.board.safeParse(b.key).success, b.key).toBe(true)
    }
  })

  it('wires the FireBeetle 2 only to pins on its header, clear of USB, UART and PSRAM', () => {
    const fb = board('firebeetle2_s3')
    const onHeader = new Set([...fb.header!.left, ...fb.header!.right].map((p) => p.gpio).filter((n) => n !== undefined))
    for (const [key, n] of Object.entries(fb.pins)) {
      expect(onHeader.has(n), `${key} on IO${n}`).toBe(true)
      // (TX and RX carry the start-up text: only a touch button, with a resistor, may sit there.)
      if (!key.startsWith('btn_')) expect([43, 44], key).not.toContain(n)
      expect([19, 20, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 45, 46]).not.toContain(n)
    }
    // The screen sits on the board's own GDI display pins.
    expect(fb.pins).toMatchObject({ lcd_sck: 17, lcd_mosi: 15, lcd_cs: 18, lcd_dc: 3, lcd_rst: 38, lcd_bl: 21 })
    // The face, chest and microphone stay off the camera's pins.
    const core = usedPins({ matrix: 'max7219', audio: false, servos: false, touch: 'none' }).map((p) => fb.pins[p.key]!)
    for (const n of [...core, fb.pins.mic_sck!, fb.pins.mic_ws!, fb.pins.mic_sd!]) expect(fb.shared!.pins).not.toContain(n)
  })

  it('names pins the way the board prints them', () => {
    expect(pinName(board('firebeetle2_s3'), 4)).toBe('A0 · IO4')
    expect(pinName(board('firebeetle2_s3'), 0, 'talk_button')).toBe('BOOT button (IO0)')
    expect(pinName(board('pico_w'), 10)).toBe('GP10')
    expect(pinName(board('pico_w'), -1, 'talk_button')).toBe('BOOTSEL button')
    expect(boardName('firebeetle2_s3')).toBe('FireBeetle 2 ESP32-S3')
    expect(boardName('something_else')).toBe('something_else')
  })
})

describe('face themes and expressions', () => {
  it('every expression has a pose, and every theme draws every pose', async () => {
    const { expressionKeys, poses, faceThemes, eyeSize, pixelEyes, pixelMouths, mouthFor } = await import('../shared/face')
    for (const k of expressionKeys) expect(poses[k], k).toBeDefined()
    for (const t of faceThemes) {
      expect(eyeSize[t.key], t.key).toBeDefined()
      for (const k of expressionKeys) {
        const m = mouthFor(t.key, k)
        if (m !== 'none') expect(pixelMouths[m], `${t.key} ${k} ${m}`).toBeDefined()
        for (const eye of [poses[k].left, poses[k].right]) if (eye.shape !== 'open' && eye.shape !== 'ring') expect(pixelEyes[eye.shape], eye.shape).toBeDefined()
      }
    }
  })

  it('pixel sprites are rectangles of # and .', async () => {
    const { pixelEyes, pixelMouths } = await import('../shared/face')
    for (const [k, rows] of Object.entries({ ...pixelEyes, ...pixelMouths })) {
      for (const row of rows) {
        expect(row, k).toMatch(/^[.#]+$/)
        expect(row.length, k).toBe(rows[0]!.length)
      }
    }
  })

  it('dressed up for the day it wears that theme with its colours, and otherwise its own', async () => {
    const { faceLook, defaultSettings } = await import('../shared/settings')
    expect(faceLook(defaultSettings.face).theme).toBe('classic')
    const pixel = faceLook(defaultSettings.face, 'pixel')
    expect(pixel.backgroundColor).toBe('#000000')
    expect(pixel.theme).toBe('pixel')
    expect(faceLook({ ...defaultSettings.face, eyeColor: '#123456' }).eyeColor).toBe('#123456')
  })

  it('the default face theme is the one from the design', async () => {
    const { defaultSettings } = await import('../shared/settings')
    expect(defaultSettings.face.theme).toBe('classic')
    expect(defaultSettings.face.eyeColor).toBe('#93e3fb')
  })
})

describe('drawn chest animations', () => {
  it('accepts a drawn animation in the settings and as a command', async () => {
    const { chestSettings, defaultSettings } = await import('../shared/settings')
    const custom = { key: 'custom-abc123', label: 'Wink', color: '#ff4f8b', frameMs: 200, frames: [Array(8).fill('#.#.#.#.')] }
    expect(chestSettings.safeParse({ ...defaultSettings.chest, custom: [custom], idleAnimation: custom.key }).success).toBe(true)
    expect(chestSettings.safeParse({ ...defaultSettings.chest, custom: [{ ...custom, frames: [['#']] }] }).success).toBe(false)
    expect(commandSchema.safeParse({ type: 'chest', name: 'custom-abc123' }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'chest', name: '../etc' }).success).toBe(false)
  })
})

describe('firmware data files', () => {
  it('are valid Python', async () => {
    const { spawnSync } = await import('node:child_process')
    if (spawnSync('python3', ['--version']).status !== 0) return
    const { faceDataPy, chestFramesPy, clockDataPy } = await import('../server/utils/firmware')
    for (const source of [faceDataPy(), chestFramesPy(), clockDataPy()]) {
      const r = spawnSync('python3', ['-c', 'import ast, sys; ast.parse(sys.stdin.read())'], { input: source })
      expect(r.status, r.stderr.toString()).toBe(0)
    }
  })
})

describe('AI replies', () => {
  it('still says something when the reply is not clean JSON', async () => {
    const { parseReply } = await import('../server/utils/ai')
    expect(parseReply('{"say":"Hi!","expression":"happy","chest":"heartbeat","gesture":"wave"}').expression).toBe('happy')
    expect(parseReply('{"say":"Hi!","expression":"ecstatic","chest":"nope","gesture":"wave"}')).toEqual({ say: 'Hi!', expression: 'neutral', chest: 'speaking', gesture: 'wave', screen: '', actions: [] })
    expect(parseReply('Just words, no JSON').say).toBe('Just words, no JSON')
  })
})

describe('clock faces', () => {
  const at = { y: 2026, mo: 12, d: 14, h: 21, m: 7, s: 42, wd: 0 }

  it('every face draws on the screen, in valid colours, with every option', async () => {
    const { clockFaces, clockShapes } = await import('../shared/clock')
    for (const f of clockFaces) {
      for (const opts of [{ hour24: true, showSeconds: true, showDate: true }, { hour24: false, showSeconds: false, showDate: false }]) {
        const shapes = clockShapes(f.key, at, opts, f.colors)
        expect(shapes.length, f.key).toBeGreaterThan(5)
        expect(shapes[0], f.key).toEqual(['r', 0, 0, 240, 240, f.colors.bg])
        for (const s of shapes) {
          const color = s[s.length - 1] as string
          expect(color, `${f.key} ${JSON.stringify(s)}`).toMatch(/^#[0-9a-f]{6}$/)
          const nums = JSON.stringify(s.slice(1, -1)).match(/-?\d+(\.\d+)?/g)!.map(Number)
          for (const n of nums) {
            expect(Number.isInteger(n), `${f.key}: whole pixels only (${JSON.stringify(s)})`).toBe(true)
            expect(n, f.key).toBeGreaterThanOrEqual(0)
            expect(n, f.key).toBeLessThanOrEqual(240)
          }
        }
      }
    }
  })

  it('shows the time it is given', async () => {
    const { clockShapes, FONT } = await import('../shared/clock')
    const opts = { hour24: true, showSeconds: true, showDate: false }
    // Different minutes, different picture; the same time, the same picture.
    const a = clockShapes('digital', at, opts, { bg: '#000000', fg: '#ffffff', accent: '#ff0000' })
    const b = clockShapes('digital', { ...at, m: 8 }, opts, { bg: '#000000', fg: '#ffffff', accent: '#ff0000' })
    expect(a).not.toEqual(b)
    expect(clockShapes('digital', at, opts, { bg: '#000000', fg: '#ffffff', accent: '#ff0000' })).toEqual(a)
    for (const [ch, rows] of Object.entries(FONT)) {
      expect(rows, ch).toHaveLength(7)
      for (const row of rows) expect(row, ch).toMatch(/^[.#]{5}$/)
    }
  })

  it('reads the wall clock in a time zone', async () => {
    const { clockTime, validTimeZone, zonedDate } = await import('../shared/clock')
    const noonUtc = new Date('2026-12-14T12:00:05Z')
    expect(clockTime('Africa/Johannesburg', noonUtc)).toEqual({ y: 2026, mo: 12, d: 14, h: 14, m: 0, s: 5, wd: 0 })
    expect(clockTime('America/New_York', noonUtc).h).toBe(7)
    expect(clockTime('Pacific/Auckland', noonUtc)).toMatchObject({ d: 15, h: 1, wd: 1 })
    expect(validTimeZone('Mars/Olympus')).toBeUndefined()
    expect(validTimeZone('')).toBeUndefined()
    expect(zonedDate('Africa/Johannesburg', noonUtc).getHours()).toBe(14)
  })

  it('robots get the clock settings and its colours in their config', async () => {
    const { defaultSettings, settingsSchema } = await import('../shared/settings')
    expect(settingsSchema.safeParse(defaultSettings).success).toBe(true)
    expect(settingsSchema.shape.clock.safeParse({ ...defaultSettings.clock, timeZone: 'Nowhere/Land' }).success).toBe(false)
    expect(settingsSchema.shape.clock.safeParse({ ...defaultSettings.clock, timeZone: 'Africa/Johannesburg' }).success).toBe(true)
  })

  it('the firmware gets the font and the clock module', async () => {
    const { clockDataPy, firmwareFiles } = await import('../server/utils/firmware')
    const py = clockDataPy()
    expect(py).toContain('FONT = {')
    expect(py).toContain('SEGMENTS = {')
    expect(firmwareFiles).toContain('clock.py')
  })
})

describe('retired face themes', () => {
  it('Toon is gone, and nothing asks for it', async () => {
    const { faceThemes, faceTheme, retiredThemes } = await import('../shared/face')
    const { settingsSchema, defaultSettings } = await import('../shared/settings')
    expect(retiredThemes).toContain('toon')
    expect(faceThemes.map((t) => t.key)).not.toContain('toon')
    expect(faceTheme('toon').key).toBe('classic')
    expect(settingsSchema.shape.face.safeParse({ ...defaultSettings.face, theme: 'toon' }).success).toBe(false)
  })
})

describe('startup show', () => {
  it('the chest ring fills in step with the face ring, and the timings add up', async () => {
    const { chestAnimation, frameDuration } = await import('../shared/chest')
    const { startupTimeline, ringLit, startupRing } = await import('../shared/startup')
    const a = chestAnimation('startup', [])
    expect(a.once).toBe(true)
    let t = 0
    const starts: number[] = []
    for (let i = 0; i < a.frames.length; i++) {
      starts.push(t)
      t += frameDuration(a, i)
    }
    // Frame 2 is the first ring frame; the last frame (the heart) comes up as the eyes open.
    expect(starts[2]).toBe(startupTimeline.sparkEnd)
    expect(starts[12]).toBe(startupTimeline.ringEnd)
    expect(starts[a.frames.length - 1]).toBe(startupTimeline.hello)
    expect(ringLit(startupTimeline.ringEnd - 1)).toBe(startupRing.dots)
    expect(ringLit(startupTimeline.sparkEnd)).toBe(1)
  })

  it('each chime is short and its top note lands around when the eyes open', async () => {
    const { chimes, chimeMs, startupTimeline } = await import('../shared/startup')
    for (const c of chimes) {
      expect(chimeMs(c)).toBeLessThanOrEqual(1000)
      const last = Math.max(...c.notes.map((n) => n.at))
      expect(Math.abs(startupTimeline.chimeAt + last - startupTimeline.hello)).toBeLessThanOrEqual(60)
    }
  })

  it('robots and the firmware get the startup settings', async () => {
    const { defaultSettings, settingsSchema } = await import('../shared/settings')
    expect(settingsSchema.shape.startup.safeParse({ enabled: false, chime: 'off' }).success).toBe(true)
    expect(settingsSchema.shape.startup.safeParse({ enabled: true, chime: 'kazoo' }).success).toBe(false)
    expect(defaultSettings.startup.enabled).toBe(true)
    const { startupDataPy, firmwareFiles } = await import('../server/utils/firmware')
    const py = startupDataPy()
    expect(py).toContain('TIMELINE = {')
    expect(py).toContain('"twinkle": ((0, 1047, 1047, 420, 0.7),')
    expect(firmwareFiles).toContain('startup.py')
  })
})

describe('listening tones', () => {
  it('are short, tell the three moments apart, and go to the robot as loud as they are set', async () => {
    const { defaultTones, fromWire, robotTones, toneMoments, toneSetKeys, toneSets } = await import('../shared/tones')
    const { chimeMs, renderNotes } = await import('../shared/startup')
    expect(toneSets.map((s) => s.key)).toEqual([...toneSetKeys])
    for (const s of toneSets) {
      // It only listens once the first is over.
      expect(chimeMs({ notes: s.start })).toBeLessThanOrEqual(270)
      expect(chimeMs({ notes: s.heard })).toBeLessThanOrEqual(270)
      expect(chimeMs({ notes: s.nothing })).toBeLessThanOrEqual(460)
      const end = (n: { freq: number; to?: number }) => n.to ?? n.freq
      if (s.key !== 'tick') {
        expect(end(s.start.at(-1)!), `${s.key} goes up when it listens`).toBeGreaterThan(s.start[0]!.freq)
        expect(end(s.nothing.at(-1)!), `${s.key} goes down when it stops`).toBeLessThan(s.nothing[0]!.freq)
      }
      expect(s.heard.at(-1)!.freq).toBe(s.heard[0]!.freq)
      for (const m of toneMoments) expect(Math.max(...renderNotes(s[m], 100)!)).toBeLessThan(0.6)
    }
    const wire = robotTones({ ...defaultTones, heard: false, volume: 50 })
    expect(wire.heard).toEqual([])
    expect(wire.start[0]).toEqual([0, 1480, 1480, 70, 0.3, 55])
    expect(fromWire(wire.start)).toHaveLength(2)
    expect(robotTones(defaultTones, true)).toEqual({ start: [], heard: [], nothing: [] })
  })
})

describe('weather on the chest and the face', () => {
  it('maps weather codes to icons, with the moon at night', async () => {
    const { describeWeatherCode } = await import('../shared/weather')
    expect(describeWeatherCode(0).icon).toBe('sun')
    expect(describeWeatherCode(0, false)).toEqual({ text: 'clear night', icon: 'night' })
    expect(describeWeatherCode(2).icon).toBe('partly')
    expect(describeWeatherCode(2, false).icon).toBe('cloud')
    expect(describeWeatherCode(45).icon).toBe('fog')
    expect(describeWeatherCode(95).icon).toBe('storm')
    expect(describeWeatherCode(1234).icon).toBe('cloud')
  })

  it('every icon is a chest animation, and "Current weather" can be picked', async () => {
    const { weatherIcons } = await import('../shared/weather')
    const { chestKeyPattern } = await import('../shared/chest')
    for (const icon of weatherIcons) expect(chestAnimations.some((a) => a.key === icon), icon).toBe(true)
    expect(chestAnimations.some((a) => a.key === 'weather')).toBe(true)
    expect(chestKeyPattern.test('weather')).toBe(true)
  })

  it('draws the temperature on 8x8, or leaves it out when it does not fit', async () => {
    const { tempFrame } = await import('../shared/weather')
    expect(tempFrame(23)).toEqual(['.......#', '........', '###.###.', '..#...#.', '###..##.', '#.....#.', '###.###.', '........'])
    expect(tempFrame(-4)![4]).toBe('##.###..')
    expect(tempFrame(7)![0]).toBe('.......#')
    expect(tempFrame(-12)).toBeNull()
    expect(tempFrame(104)).toBeNull()
  })

  it('the chest plays the sky for about four seconds, then the temperature', async () => {
    const { robotWeather, weatherChestAnimation, WEATHER_TEMP_MS } = await import('../shared/weather')
    const w = robotWeather({ units: 'metric', current: { temperature: 23, icon: 'rain' }, days: [{ min: 14, max: 27 }] })!
    expect(w).toMatchObject({ icon: 'rain', temp: 23, hi: 27, lo: 14, unit: 'C' })
    expect(w.rows).toHaveLength(8)
    const a = weatherChestAnimation(w, true)
    const ms = a.frameMs as number[]
    expect(a.frames).toHaveLength(ms.length)
    expect(ms.at(-1)).toBe(WEATHER_TEMP_MS)
    expect(ms.slice(0, -1).reduce((x, y) => x + y, 0)).toBeGreaterThanOrEqual(4000)
    expect(a.color).toBe(chestAnimations.find((c) => c.key === 'rain')!.color)
    expect(weatherChestAnimation(w, false).frames).toHaveLength(ms.length - 1)
    expect(weatherChestAnimation(null, true).key).toBe('weather')
  })

  it('the weather faces draw every sky in whole pixels on the screen', async () => {
    const { clockFaces, clockShapes } = await import('../shared/clock')
    const { weatherIcons } = await import('../shared/weather')
    const at = { y: 2026, mo: 12, d: 14, h: 21, m: 7, s: 42, wd: 0 }
    for (const f of clockFaces.filter((c) => c.kind === 'weather')) {
      for (const icon of weatherIcons) {
        for (const temp of [-9, -4, 0, 7, 23, 99]) {
          for (const s of [0, 1, 2, 3]) {
            const shapes = clockShapes(f.key, { ...at, s }, { hour24: s % 2 === 0, showSeconds: true, showDate: s < 2 }, f.colors, { icon, temp, hi: temp + 5, lo: temp - 5, unit: 'C', rows: [] })
            for (const sh of shapes) {
              const nums = JSON.stringify(sh.slice(1, -1)).match(/-?\d+(\.\d+)?/g)!.map(Number)
              for (const n of nums) expect(Number.isInteger(n) && n >= 0 && n <= 240, `${f.key} ${icon}: ${JSON.stringify(sh)}`).toBe(true)
            }
          }
        }
      }
      // No weather yet: it says so instead of making one up.
      expect(JSON.stringify(clockShapes(f.key, at, { hour24: true, showSeconds: true, showDate: true }, f.colors, null))).not.toContain(SKY_SUN)
    }
  })

  it('the firmware gets the sky colours, the words and the chest timings', async () => {
    const { clockDataPy, chestFramesPy } = await import('../server/utils/firmware')
    expect(clockDataPy()).toContain('SKY = {')
    expect(clockDataPy()).toContain('WEATHER_WORDS = {')
    expect(chestFramesPy()).toContain('WEATHER_ICON_MS = 4000')
    const { defaultSettings } = await import('../shared/settings')
    expect(defaultSettings.chest.weatherTemp).toBe(true)
  })
})

const SKY_SUN = '#ffc531'
