// What makes the face look alive: how one expression turns into the next, when the eyes blink, where
// they glance, how they breathe, nod and follow the voice. This file decides all of that and draws
// nothing: the portal's preview (RobotFace.vue) and the robot (firmware/face.py) both ask it, many
// times a second, what the eyes are doing right now, and each draws the answer with its own tools.
//
// firmware/life.py is the same thing in MicroPython, line for line. It is all whole-number
// arithmetic (sizes in 1024ths, positions in 16ths of a pixel, time in milliseconds), for two reasons:
// the two versions give exactly the same answers, which a test checks step by step, and on the robot
// nothing is left behind in memory for the tidy-up to stop and collect in the middle of a blink.
import type { EyePose, EyeShape, ExtraKey, FaceThemeKey, MouthKey, Pose } from './face'
import { poseFor, sized } from './face'

/** The numbers behind the movement. The firmware gets them in face_data.py. */
export const lifeNumbers = {
  /** One expression turning into another with the same kind of eye: the eyes change size, lids and height over this long. */
  blendMs: 240,
  /** Another kind of eye (open to a happy arch, a heart): the old one squeezes shut, the new one opens with a little bounce. */
  squashOutMs: 90,
  squashInMs: 170,
  /** How far shut the squeeze goes, and how far past full the new eye opens for a moment (1024 = fully open). */
  squashMin: 123,
  overshoot: 61,
  /** A blink: quick to close, a moment shut, slower to open. */
  blinkCloseMs: 70,
  blinkShutMs: 40,
  blinkOpenMs: 130,
  blinkMin: 82,
  /** Out of a hundred blinks, how many are followed by a second one. */
  doubleBlinkPct: 14,
  doubleBlinkGapMs: 150,
  /** Eyes that jump a long way often blink on the way, as people's do. */
  gazeBlinkPct: 35,
  /** How quickly the eyes get to where they look (smaller is snappier). */
  gazeTauMs: 50,
  /** Where an idle glance can go, in pixels. */
  gazeX: [-11, -8, -5, 5, 8, 11],
  gazeY: [-6, -3, 0, 0, 3, 5],
  /** Breathing: the eyes swell and settle by this much (of 1024) over this long. */
  breatheMs: 4200,
  breathe: 18,
  /** The mouth while talking: how loud (0..255) each of its four openings starts, and how fast it closes again. */
  talkSteps: [16, 56, 104, 160],
  talkFallMs: 170,
  /** Listening: how loud what it hears must be for the mouth and chest to show it (a little, a lot). */
  hearSteps: [24, 90],
  /** How often each face blinks, as a percentage of the usual wait (more is slower). */
  blinkPct: { listening: 160, thinking: 130, bored: 150, surprised: 170, scared: 45, sad: 130 } as Record<string, number>,
  /** A voice to move the mouth to when there is none to hear (no speaker, or the portal's preview): how loud, 0 to 255, for each stretch of `pretendMs`. Words of a few syllables with gaps between. */
  pretend: [210, 120, 60, 180, 240, 90, 0, 0, 150, 220, 70, 170, 110, 0, 0, 230, 140, 60, 200, 0, 0, 0, 160, 240, 100, 190, 80, 0],
  pretendMs: 85,
}

/** Things the eyes can do by themselves, since there is no neck: [milliseconds from the start, x, y] to pass through. */
export const eyeMoves = {
  /** Yes: down and up, twice. */
  nod: [[0, 0, 0], [140, 0, 7], [300, 0, -4], [460, 0, 7], [620, 0, -3], [800, 0, 0]],
  /** No: side to side. */
  shake: [[0, 0, 0], [130, -10, 0], [330, 10, 0], [530, -10, 0], [730, 10, 0], [900, 0, 0]],
  /** A roll of the eyes: up and around. */
  roll: [[0, 0, 0], [160, -8, -4], [320, 0, -7], [480, 8, -4], [640, 9, 2], [820, 0, 0]],
  /** A quick look both ways. */
  dart: [[0, 0, 0], [90, -11, 0], [420, -11, 0], [520, 11, 0], [850, 11, 0], [960, 0, 0]],
  /** Looking up and away, as when trying to remember. */
  ponder: [[0, 0, 0], [220, 8, -6], [1500, 9, -6], [1750, 0, 0]],
  /** A slow look down and back: bashful, or sorry. */
  dip: [[0, 0, 0], [300, -3, 7], [1300, -3, 7], [1600, 0, 0]],
} as const satisfies Record<string, readonly (readonly [number, number, number])[]>
export type EyeMoveKey = keyof typeof eyeMoves
export const eyeMoveKeys = Object.keys(eyeMoves) as [EyeMoveKey, ...EyeMoveKey[]]

/** An eye as numbers: width and height (1024 = the theme's normal eye), how far down (16ths of a pixel), and how deep the lid cuts at the nose side and at the outer side (256 = the full cut). */
export function eyeNumbers(p: EyePose): number[] {
  const lid = p.lid
  return [Math.round((p.w ?? 1) * 1024), Math.round((p.h ?? 1) * 1024), Math.round((p.dy ?? 0) * 16), lid === 'angry' || lid === 'flat' ? 256 : 0, lid === 'sad' || lid === 'flat' ? 256 : 0]
}

/** 0..256 in, 0..256 out: slow, fast, slow. */
function smooth(x: number): number {
  return (x * x * (768 - 2 * x)) >> 16
}

interface Eye {
  shape: EyeShape
  to: EyeShape
  /** Where the blend started, where it is going and where it is now: [w, h, dy, lid at the nose, lid outside]. */
  a: number[]
  b: number[]
  v: number[]
  /** Squeezed shut by this much for the change of shape (1024 = not at all). */
  sq: number
  squashed: boolean
  /** What to draw: [w, h, dy, lid at the nose, lid outside, how far open]. */
  out: number[]
}

const newEye = (): Eye => ({ shape: 'open', to: 'open', a: [1024, 1024, 0, 0, 0], b: [1024, 1024, 0, 0, 0], v: [1024, 1024, 0, 0, 0], sq: 1024, squashed: false, out: [1024, 1024, 0, 0, 0, 1024] })

export class Life {
  /** Milliseconds this face has been alive (it starts over after three days, which nobody will notice). */
  t = 0
  seed: number
  /** About this long between blinks, in milliseconds. 0: never. */
  blinkMs = 4000
  lookAround = true
  /** Steady eyes: they keep their exact shape (no leaning toward where they look, no breathing). */
  steady = false
  /** The expression asked for, and the one whose mouth and extras are showing (it changes halfway through a blend). */
  key = 'neutral'
  shownKey = 'neutral'
  shown: Pose = poseFor('neutral')
  eyes: [Eye, Eye] = [newEye(), newEye()]
  /** How far into a blend it is, or -1. */
  blend = -1
  private outMs = 0
  private inMs = 0
  private lerpMs = 0
  // Blinking.
  private bt = -1
  private bl = 2500
  private again = false
  private bo = 1024
  // Looking around: where the eyes are and where they are going, in 16ths of a pixel.
  gx = 0
  gy = 0
  private tx = 0
  private ty = 0
  private gl = 2000
  private away = false
  private held = 0
  private mv: readonly (readonly [number, number, number])[] | null = null
  private me = 0
  /** A shake or a bounce of the whole eye, in pixels. */
  ox = 0
  oy = 0
  // Talking and listening.
  private env = 0
  /** -1 while it is not talking; otherwise how far the mouth is open, 0 to 4. */
  talk = -1
  /** While listening: how much it hears, 0 to 2. */
  heard = 0
  private henv = 0

  constructor(seed = 1) {
    this.seed = (seed % 65536) + 1
    this.snap('neutral')
  }

  /** A whole number from 0 to n - 1. Not for secrets: for when to blink. */
  rand(n: number): number {
    this.seed = (this.seed * 75 + 74) % 65537
    return this.seed % n
  }

  /** Shows an expression at once, with no blend (the first face, or after the screen showed something else). */
  snap(key: string): void {
    const p = poseFor(key)
    this.key = this.shownKey = key
    this.shown = p
    const sides = [p.left, p.right]
    for (let i = 0; i < 2; i++) {
      const e = this.eyes[i]!
      const n = eyeNumbers(sides[i]!)
      for (let k = 0; k < 5; k++) e.a[k] = e.b[k] = e.v[k] = n[k]!
      e.shape = e.to = sides[i]!.shape
      e.sq = 1024
      e.squashed = false
    }
    this.blend = -1
  }

  /** Turns the face into this expression. `slow` stretches the change (256 = the usual speed, 1024 = four times as long: eyes drooping shut). */
  pose(key: string, slow = 256): void {
    if (key === this.key && this.blend < 0) return
    const p = poseFor(key)
    this.key = key
    const sides = [p.left, p.right]
    for (let i = 0; i < 2; i++) {
      const e = this.eyes[i]!
      const n = eyeNumbers(sides[i]!)
      for (let k = 0; k < 5; k++) {
        e.a[k] = e.v[k]!
        e.b[k] = n[k]!
      }
      e.to = sides[i]!.shape
      e.squashed = false
    }
    this.outMs = (lifeNumbers.squashOutMs * slow) >> 8
    this.inMs = (lifeNumbers.squashInMs * slow) >> 8
    this.lerpMs = (lifeNumbers.blendMs * slow) >> 8
    this.blend = 0
  }

  /** The eyes pop open into the face that is showing: after the clock, the thinking network or a message. */
  popIn(): void {
    this.snap(this.key)
    this.outMs = 0
    this.inMs = lifeNumbers.squashInMs
    this.lerpMs = 0
    for (const e of this.eyes) {
      e.sq = lifeNumbers.squashMin
      e.squashed = true
    }
    this.blend = 0
  }

  /** How loud it is talking right now, 0 to 255, or -1 when it stops. */
  speak(level: number): void {
    if (level < 0) {
      this.talk = -1
      this.env = 0
      return
    }
    if (level > this.env) this.env = level
    if (this.talk < 0) this.talk = 0
  }

  /** How loud what it hears is, 0 to 255. */
  hear(level: number): void {
    if (level > this.henv) this.henv = level
  }

  /** Look there (pixels from the middle) for this long, whatever the face says. */
  look(x: number, y: number, ms = 3000): void {
    this.tx = x * 16
    this.ty = y * 16
    this.held = ms
    this.mv = null
  }

  /** A nod, a shake of the eyes, a roll. */
  move(name: string): void {
    const m = (eyeMoves as Record<string, readonly (readonly [number, number, number])[]>)[name]
    if (!m) return
    this.mv = m
    this.me = 0
    this.held = 0
  }

  /** Moves everything on by `dt` milliseconds. */
  step(dt: number): void {
    const N = lifeNumbers
    this.t = (this.t + dt) & 0x0fffffff
    // --- one expression turning into another ---
    if (this.blend >= 0) {
      this.blend += dt
      const b = this.blend
      if (b >= this.outMs && this.shownKey !== this.key) {
        this.shownKey = this.key
        this.shown = poseFor(this.key)
      }
      let busy = false
      for (const e of this.eyes) {
        if (e.to !== e.shape) {
          // Another kind of eye: squeeze the old one shut first.
          if (b < this.outMs) {
            const x = Math.floor((b * 256) / this.outMs)
            e.sq = 1024 - (((1024 - N.squashMin) * ((x * x) >> 8)) >> 8)
            busy = true
            continue
          }
          e.shape = e.to
          e.squashed = true
          for (let k = 0; k < 5; k++) e.v[k] = e.b[k]!
        }
        if (e.squashed) {
          // ...then the new one opens, a touch too far, and settles.
          const x = this.inMs > 0 ? Math.floor(((b - this.outMs) * 256) / this.inMs) : 256
          if (x >= 256) {
            e.sq = 1024
            e.squashed = false
          } else {
            busy = true
            if (x < 192) {
              const y = 256 - Math.floor((x * 256) / 192)
              e.sq = 1024 + N.overshoot - (((1024 + N.overshoot - N.squashMin) * ((y * y) >> 8)) >> 8)
            } else e.sq = 1024 + ((N.overshoot * (256 - x)) >> 6)
          }
        } else if (b < this.lerpMs) {
          const s = smooth(Math.floor((b * 256) / this.lerpMs))
          for (let k = 0; k < 5; k++) e.v[k] = e.a[k]! + (((e.b[k]! - e.a[k]!) * s) >> 8)
          busy = true
        } else for (let k = 0; k < 5; k++) e.v[k] = e.b[k]!
      }
      if (!busy) this.blend = -1
    }
    const p = this.shown
    // --- blinking ---
    if (p.blink && this.blinkMs > 0) {
      if (this.bt < 0) {
        this.bl -= dt
        if (this.bl <= 0) {
          this.bt = 0
          if (this.again) {
            this.again = false
            this.bl = this.nextBlink()
          } else if (this.rand(100) < N.doubleBlinkPct) {
            this.again = true
            this.bl = N.doubleBlinkGapMs
          } else this.bl = this.nextBlink()
        }
      }
    } else {
      this.bt = -1
      this.again = false
    }
    this.bo = 1024
    if (this.bt >= 0) {
      this.bt += dt
      const e = this.bt
      if (e < N.blinkCloseMs) {
        const x = Math.floor((e * 256) / N.blinkCloseMs)
        this.bo = 1024 - (((1024 - N.blinkMin) * ((x * x) >> 8)) >> 8)
      } else if (e < N.blinkCloseMs + N.blinkShutMs) this.bo = N.blinkMin
      else if (e < N.blinkCloseMs + N.blinkShutMs + N.blinkOpenMs) {
        const y = 256 - Math.floor(((e - N.blinkCloseMs - N.blinkShutMs) * 256) / N.blinkOpenMs)
        this.bo = 1024 - (((1024 - N.blinkMin) * ((y * y) >> 8)) >> 8)
      } else this.bt = -1
    }
    // --- where the eyes look ---
    if (this.mv) {
      this.me += dt
      const m = this.mv
      const last = m[m.length - 1]!
      if (this.me >= last[0]) {
        this.mv = null
        this.tx = last[1] * 16
        this.ty = last[2] * 16
        this.away = false
        this.gl = 600
      } else {
        let i = 1
        while (m[i]![0] <= this.me) i++
        const k0 = m[i - 1]!
        const k1 = m[i]!
        const s = smooth(Math.floor(((this.me - k0[0]) * 256) / (k1[0] - k0[0])))
        this.gx = this.tx = k0[1] * 16 + (((k1[1] - k0[1]) * 16 * s) >> 8)
        this.gy = this.ty = k0[2] * 16 + (((k1[2] - k0[2]) * 16 * s) >> 8)
      }
    } else if (this.held > 0) this.held -= dt
    else if (p.gaze) {
      this.tx = p.gaze[0] * 16
      this.ty = p.gaze[1] * 16
    } else if (!this.lookAround) this.tx = this.ty = 0
    else {
      this.gl -= dt
      if (this.gl <= 0) {
        const was = this.tx
        if (this.away && this.rand(100) < 65) {
          // Back to whoever is in front of it, never to quite the same spot.
          this.tx = (this.rand(3) - 1) * 16
          this.ty = (this.rand(3) - 1) * 8
          this.away = false
          this.gl = (1800 + this.rand(3400)) * (this.talk >= 0 ? 2 : 1)
        } else {
          this.tx = N.gazeX[this.rand(6)]! * 16
          this.ty = N.gazeY[this.rand(6)]! * 16
          this.away = true
          this.gl = 450 + this.rand(this.talk >= 0 ? 500 : 1300)
        }
        const jump = this.tx > was ? this.tx - was : was - this.tx
        if (jump > 190 && this.bt < 0 && p.blink && this.blinkMs > 0 && this.rand(100) < N.gazeBlinkPct) this.bt = 0
      }
    }
    if (!this.mv) {
      const k = Math.floor((dt * 256) / (dt + N.gazeTauMs))
      let d = this.tx - this.gx
      if (d > -6 && d < 6) this.gx = this.tx
      else this.gx += ((d * k) >> 8) || (d > 0 ? 1 : -1)
      d = this.ty - this.gy
      if (d > -6 && d < 6) this.gy = this.ty
      else this.gy += ((d * k) >> 8) || (d > 0 ? 1 : -1)
    }
    // --- a bounce, a tremble ---
    this.ox = this.oy = 0
    if (p.motion === 'bounce') this.oy = [0, -2, -4, -2][Math.floor(this.t / 120) % 4]!
    else if (p.motion === 'tremble') this.ox = Math.floor(this.t / 60) % 2 ? 1 : -1
    // --- the voice ---
    if (this.talk >= 0) {
      const s = N.talkSteps
      const e = this.env
      // A little slack either way, so a steady voice doesn't make the mouth flutter between two openings.
      let lv = this.talk
      while (lv < 4 && e >= s[lv]! + 6) lv++
      while (lv > 0 && e < s[lv - 1]! - 6) lv--
      this.talk = lv
      this.env -= Math.floor((dt * 255) / N.talkFallMs)
      if (this.env < 0) this.env = 0
    }
    this.heard = this.henv >= N.hearSteps[1]! ? 2 : this.henv >= N.hearSteps[0]! ? 1 : 0
    this.henv -= Math.floor((dt * 255) / 400)
    if (this.henv < 0) this.henv = 0
    // --- what to draw ---
    const ph = Math.floor(((this.t % N.breatheMs) * 1024) / N.breatheMs)
    const tri = ph < 512 ? ph - 256 : 768 - ph
    for (let i = 0; i < 2; i++) {
      const e = this.eyes[i]!
      const o = e.out
      const v = e.v
      o[0] = v[0]!
      let h = v[1]!
      let open = e.sq
      if (e.shape === 'open' || e.shape === 'ring') {
        // The eye on the side it looks to is a little taller: the face seems to turn that way.
        if (!this.steady) {
          h += (h * (i ? this.gx : -this.gx) * 17) >> 16
          if (this.blend < 0 && this.bt < 0) h += (h * N.breathe * tri) >> 18
        }
        open = (open * this.bo) >> 10
      }
      o[1] = h
      o[2] = v[2]!
      o[3] = v[3]!
      o[4] = v[4]!
      o[5] = open
    }
  }

  private nextBlink(): number {
    const pct = lifeNumbers.blinkPct[this.shownKey] ?? 100
    return Math.floor((Math.floor((this.blinkMs * (50 + this.rand(100))) / 100) * pct) / 100)
  }

  /** A count that goes up 25 times a second, for the little loops (a beating heart, Zzz). */
  get frame(): number {
    return Math.floor(this.t / 40)
  }

  get mouth(): MouthKey {
    return this.shown.mouth
  }

  get extra(): ExtraKey {
    return this.shown.extra
  }
}

// --- from numbers to pixels: the same sums in the preview and on the robot ----------------------------

/**
 * What a ring-shaped (surprised) eye adds to each theme's normal eye, and how deep a full lid cuts
 * into an eye's height there, all in 1024ths: [wider, taller, lid].
 */
export const eyeStyles: Record<FaceThemeKey, [number, number, number]> = { classic: [1024, 1024, 461], soft: [1024, 1024, 461], anime: [1147, 1126, 461], scanner: [1147, 1843, 768], pixel: [1229, 1024, 461] }

export interface EyeBox {
  cx: number
  cy: number
  /** Half width and half height of an open eye, in pixels. */
  ew: number
  eh: number
  /** How far the lid comes down at the eye's left edge and at its right edge, in pixels. */
  cut0: number
  cut1: number
}

/**
 * Where an eye goes and how big it is, in whole pixels. `side` is -1 for the eye on the left;
 * `rx`, `ry` the theme's normal eye; `wide`, `tall` what a ring-shaped eye adds in this theme (1024 = nothing);
 * `cut` how deep a full lid cuts into the eye's height (of 1024). `geo.size` is the size slider (percent).
 */
export function eyeBox(life: Life, side: number, geo: { eyeY: number; eyeDX: number; boxW: number; boxH: number; size?: number }, rx: number, ry: number, wide: number, tall: number, cut: number, into: EyeBox): EyeBox {
  const e = life.eyes[side < 0 ? 0 : 1]!
  const o = e.out
  let cx = 120 + side * geo.eyeDX + ((life.gx + 8) >> 4) + life.ox
  let cy = geo.eyeY + ((life.gy + o[2]! + 8) >> 4) + life.oy
  const size = geo.size ?? 100
  let ew = sized(rx, size)
  let eh = sized(ry, size)
  if (e.shape === 'open' || e.shape === 'ring') {
    ew = (ew * o[0]! * wide + 524288) >> 20
    eh = (((eh * o[1]! * (o[5]! >> 2)) >> 8) * tall + 524288) >> 20
    if (eh < 2) eh = 2
    // An eye never leaves its own patch of the screen: only that patch is redrawn.
    let room = (geo.boxH >> 1) - eh - 1
    if (room < 0) {
      eh += room
      room = 0
    }
    if (cy > geo.eyeY + room) cy = geo.eyeY + room
    else if (cy < geo.eyeY - room) cy = geo.eyeY - room
    room = (geo.boxW >> 1) - ew
    if (room < 0) {
      ew += room
      room = 0
    }
    const mid = 120 + side * geo.eyeDX
    if (cx > mid + room) cx = mid + room
    else if (cx < mid - room) cx = mid - room
  } else {
    // Arches, stars, hearts and spirals have their own widths; the widest (a happy arch) leaves this much room to glance in.
    const mid = 120 + side * geo.eyeDX
    let room = (geo.boxW >> 1) - sized(36, size)
    if (room < 0) room = 0
    if (cx > mid + room) cx = mid + room
    else if (cx < mid - room) cx = mid - room
  }
  const full = (2 * eh * cut + 512) >> 10
  const inner = (full * o[3]! + 128) >> 8
  const outer = (full * o[4]! + 128) >> 8
  into.cx = cx
  into.cy = cy
  into.ew = ew
  into.eh = eh
  into.cut0 = side < 0 ? outer : inner
  into.cut1 = side < 0 ? inner : outer
  return into
}

/** A size that follows how far open the eye is: a happy arch flattening before it turns into something else. */
export function squeezed(size: number, open: number, least: number): number {
  const s = (size * open + 512) >> 10
  return s < least ? least : s
}

/** Hearts, stars and spirals shrink a little rather than flatten. */
export function shrunk(size: number, open: number): number {
  return (size * (410 + ((open * 614) >> 10)) + 512) >> 10
}

/** The made-up voice (lifeNumbers.pretend): how loud, 0 to 255, at `t` milliseconds. */
export function pretendVoice(t: number): number {
  const v = lifeNumbers.pretend
  return v[Math.floor(t / lifeNumbers.pretendMs) % v.length]!
}
