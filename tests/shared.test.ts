import { describe, expect, it } from 'vitest'
import { boards } from '../shared/boards'
import { chestAnimations, frameBytes } from '../shared/chest'
import { expressionKeys } from '../shared/face'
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

describe('boards', () => {
  it('never puts two parts on one pin', () => {
    for (const b of boards) {
      const used = Object.entries(b.pins).filter(([, v]) => v >= 0)
      const pins = used.map(([, v]) => v)
      expect(new Set(pins).size, b.key).toBe(pins.length)
    }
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

  it('a robot with its own theme takes that theme\'s colours unless it has its own', async () => {
    const { faceLook, defaultSettings } = await import('../shared/settings')
    expect(faceLook(defaultSettings.face).theme).toBe('classic')
    const pixel = faceLook(defaultSettings.face, { faceTheme: 'pixel' })
    expect(pixel.backgroundColor).toBe('#000000')
    expect(faceLook(defaultSettings.face, { faceTheme: 'pixel', eyeColor: '#123456' }).eyeColor).toBe('#123456')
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
    expect(parseReply('{"say":"Hi!","expression":"ecstatic","chest":"nope","gesture":"wave"}')).toEqual({ say: 'Hi!', expression: 'neutral', chest: 'speaking', gesture: 'wave' })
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
    const { defaultSettings, settingsSchema, robotOverrides } = await import('../shared/settings')
    expect(settingsSchema.safeParse(defaultSettings).success).toBe(true)
    expect(settingsSchema.shape.clock.safeParse({ ...defaultSettings.clock, timeZone: 'Nowhere/Land' }).success).toBe(false)
    expect(settingsSchema.shape.clock.safeParse({ ...defaultSettings.clock, timeZone: 'Africa/Johannesburg' }).success).toBe(true)
    expect(robotOverrides.safeParse({ clockFace: 'orbit' }).success).toBe(true)
    expect(robotOverrides.safeParse({ clockFace: 'sundial' }).success).toBe(false)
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
    const { robotOverrides, settingsSchema, defaultSettings } = await import('../shared/settings')
    expect(retiredThemes).toContain('toon')
    expect(faceThemes.map((t) => t.key)).not.toContain('toon')
    expect(faceTheme('toon').key).toBe('classic')
    expect(settingsSchema.shape.face.safeParse({ ...defaultSettings.face, theme: 'toon' }).success).toBe(false)
    expect(robotOverrides.safeParse({ faceTheme: 'toon' }).success).toBe(false)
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
