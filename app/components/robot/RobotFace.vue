<script setup lang="ts">
// The face on the robot's round screen, drawn from the same poses, themes and sizes (in the
// screen's own 240 x 240 pixels) as the firmware's face.py, so the preview is what the robot shows.
// How it moves (blending from one expression to the next, blinking, glancing, the mouth following
// the voice) comes from shared/life.ts, which the firmware runs too (life.py), number for number.
// Every part is built from the few shapes framebuf can draw too: ellipses, rounded boxes, polygons,
// thick arcs and lines.
import type { ScreenCard } from '~~/shared/card'
import { cardScale } from '~~/shared/card'
import type { FaceLook, FaceThemeKey } from '~~/shared/face'
import { corner, defaultLook, eyeSize, faceGeometry as g, happyArch, mouthFor, PIXEL_EYE_BLOCK, PIXEL_MOUTH_BLOCK, pixelCut, pixelEyes, pixelMouths, pixelTalk, sized, spiralPoints, starPoints } from '~~/shared/face'
import type { EyeBox } from '~~/shared/life'
import { eyeBox, eyeStyles, Life, pretendVoice, shrunk, squeezed } from '~~/shared/life'
import { bitAt, season as seasonOf } from '~~/shared/seasons'
import { mixHex } from '~~/shared/color'

const props = withDefaults(
  defineProps<{
    expression?: string
    look?: Partial<FaceLook> | null
    thinking?: boolean
    text?: string[] | null
    card?: ScreenCard | null
    lookAround?: boolean
    blinkEvery?: number
    /** Freeze the animation (for small swatches in a list). */
    still?: boolean
    /** It is talking: the mouth moves, to `level` (how loud, 0 to 255) or to a pretend voice. */
    speaking?: boolean
    level?: number | null
    /** While listening: how loud what it hears is, 0 to 255. */
    hearing?: number | null
    /** A mouth that follows the voice (the face setting). */
    talkingMouth?: boolean
    /** A seasonal look to wear (a key from shared/seasons.ts). */
    season?: string | null
    /** How slowly a new expression comes on (256 = the usual speed). */
    slow?: number
  }>(),
  { expression: 'neutral', look: null, thinking: false, text: null, card: null, lookAround: true, blinkEvery: 4, still: false, speaking: false, level: null, hearing: null, talkingMouth: true, season: null, slow: 256 },
)

const dressed = computed(() => seasonOf(props.season))
const L = computed<FaceLook>(() => ({ ...defaultLook, ...Object.fromEntries(Object.entries(props.look ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '')), ...(dressed.value?.colors?.eye ? { eyeColor: dressed.value.colors.eye } : {}), ...(dressed.value?.colors?.accent ? { accentColor: dressed.value.colors.accent } : {}) }))
const theme = computed<FaceThemeKey>(() => L.value.theme)
const uid = useId()

// The same thing the robot runs (firmware/life.py). `beat` goes up whenever it has moved on, so the
// drawing below is worked out again.
const life = new Life(Math.floor(Math.random() * 65536))
life.snap(props.expression)
life.step(0)
const beat = ref(0)

// Neural network: the same layers as the firmware, scaled to a 170 px square in the middle.
const N = 170
const layers = [3, 4, 4, 3]
const nodes = layers.flatMap((count, li) =>
  Array.from({ length: count }, (_, k) => ({ x: (240 - N) / 2 + N * (0.12 + (0.76 * li) / (layers.length - 1)), y: (240 - N) / 2 + N * (0.5 + (k - (count - 1) / 2) * 0.23), layer: li })),
)
const edges = nodes.flatMap((a, ai) => nodes.flatMap((b, bi) => (b.layer === a.layer + 1 ? [[ai, bi] as [number, number]] : [])))
const signals = ref<{ edge: number; t: number }[]>([])
const glow = ref<number[]>(nodes.map(() => 0))

let raf = 0
let last = 0

function step(now: number) {
  raf = requestAnimationFrame(step)
  // About 25 times a second, the pace the robot aims for.
  const dt = Math.round(now - last)
  if (dt < 40) return
  last = now
  life.blinkMs = Math.round(props.blinkEvery * 1000)
  life.lookAround = props.lookAround
  life.steady = Boolean(L.value.steady)
  if (props.speaking) life.speak(props.level ?? pretendVoice(life.t))
  else if (life.talk >= 0) life.speak(-1)
  if (props.hearing) life.hear(props.hearing)
  life.step(Math.min(dt, 250))
  beat.value++
  if (props.thinking) stepNeural()
}

// A new face: the eyes blend into it (or squeeze shut and open as the new kind of eye), like the firmware.
watch(
  () => props.expression,
  (e) => {
    if (props.still) {
      life.snap(e)
      life.step(0)
      beat.value++
    } else life.pose(e, props.slow)
  },
)
// Back from the thinking network or a message: the eyes pop open.
watch(
  () => props.thinking || Boolean(props.text?.length || props.card),
  (away) => {
    if (!away && !props.still) life.popIn()
  },
)

const cardRows = computed(() => {
  if (!props.card) return null
  const { title, lines } = props.card
  const scale = cardScale(lines)
  const step = 8 * scale + 12
  const top = (title ? 134 : 126) - Math.floor((lines.length * step) / 2)
  // The robot's letters are 8 x 8 pixels, enlarged; here the same places with the page's own font.
  const row = (text: string, y: number, times: number, isTitle = false) => ({ text, y: y + 7.5 * times, size: 10.5 * times, width: text.length * 8 * times - times, title: isTitle })
  return [...(title ? [row(title, top - 32, 2, true)] : []), ...lines.map((line, i) => row(line, top + i * step, scale))]
})

function stepNeural() {
  if (signals.value.length < 6 && Math.random() < 0.5) {
    const starts = Math.random() < 0.6 ? edges.map((e, i) => [e, i] as const).filter(([e]) => nodes[e[0]]!.layer === 0).map(([, i]) => i) : edges.map((_, i) => i)
    signals.value.push({ edge: starts[Math.floor(Math.random() * starts.length)]!, t: 0 })
  }
  const alive: { edge: number; t: number }[] = []
  for (const s of signals.value) {
    s.t += 0.12
    if (s.t >= 1) {
      const b = edges[s.edge]![1]
      glow.value[b] = 6
      const next = edges.map((e, i) => [e, i] as const).filter(([e]) => e[0] === b).map(([, i]) => i)
      if (next.length && Math.random() < 0.8) alive.push({ edge: next[Math.floor(Math.random() * next.length)]!, t: 0 })
    } else alive.push(s)
  }
  signals.value = alive
  glow.value = glow.value.map((v) => Math.max(0, v - 1))
}

onMounted(() => {
  if (!props.still) {
    last = performance.now()
    raf = requestAnimationFrame(step)
  }
})
onBeforeUnmount(() => cancelAnimationFrame(raf))

/** A nod, a shake, a roll of the eyes (shared/life.ts: eyeMoves). */
function move(name: string) {
  life.move(name)
}
defineExpose({ move, life })

// --- Shapes ------------------------------------------------------------------------------------

type Shape = { tag: string; attrs: Record<string, string | number> }
const ellipse = (cx: number, cy: number, rx: number, ry: number, fill: string): Shape => ({ tag: 'ellipse', attrs: { cx, cy, rx: Math.max(0.5, rx), ry: Math.max(0.5, ry), fill } })
const rrect = (cx: number, cy: number, w: number, h: number, r: number, fill: string): Shape => ({
  tag: 'rect',
  attrs: { x: cx - w / 2, y: cy - h / 2, width: Math.max(1, w), height: Math.max(1, h), rx: Math.max(0, Math.min(r, w / 2, h / 2)), fill },
})
const poly = (pts: [number, number][], fill: string): Shape => ({ tag: 'polygon', attrs: { points: pts.map((p) => p.join(',')).join(' '), fill } })
const line = (pts: [number, number][], stroke: string, width: number): Shape => ({
  tag: 'polyline',
  attrs: { points: pts.map((p) => p.join(',')).join(' '), stroke, 'stroke-width': width, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
})

/** A thick half-ellipse: top=true is ∩ (a happy eye), false is ∪ (a closed eye, a smile). Round ends, like the firmware. */
function arc(cx: number, cy: number, rx: number, ry: number, t: number, top: boolean, fill: string): Shape[] {
  const sweep = top ? 1 : 0
  const d = `M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 ${sweep} ${cx + rx} ${cy} L ${cx + rx - t} ${cy} A ${rx - t} ${Math.max(1, ry - t)} 0 0 ${1 - sweep} ${cx - rx + t} ${cy} Z`
  const e = t / 2
  return [{ tag: 'path', attrs: { d, fill } }, ellipse(cx - rx + e, cy, e, e, fill), ellipse(cx + rx - e, cy, e, e, fill)]
}

function sprite(rows: string[], cx: number, cy: number, block: number, fill: string, gap = 1): Shape[] {
  const w = rows[0]!.length * block
  const h = rows.length * block
  const out: Shape[] = []
  rows.forEach((row, r) =>
    row.split('').forEach((ch, c) => {
      if (ch === '#') out.push({ tag: 'rect', attrs: { x: Math.round(cx - w / 2) + c * block, y: Math.round(cy - h / 2) + r * block, width: block - gap, height: block - gap, fill } })
    }),
  )
  return out
}

function heart(cx: number, cy: number, s: number, fill: string): Shape[] {
  return [
    ellipse(cx - s / 2, cy - s / 3, s / 2 + 1, s / 2 + 1, fill),
    ellipse(cx + s / 2, cy - s / 3, s / 2 + 1, s / 2 + 1, fill),
    poly([[cx - s - 1, cy - s / 4], [cx + s + 1, cy - s / 4], [cx, cy + s]], fill),
  ]
}

/** A box of half sizes with corners as round as the slider says (firmware: Canvas.block). */
function block(cx: number, cy: number, ew: number, eh: number, roundness: number, fill: string): Shape {
  const [rx, ry] = corner(ew, eh, roundness)
  return { tag: 'rect', attrs: { x: cx - ew, y: cy - eh, width: Math.max(1, 2 * ew), height: Math.max(1, 2 * eh), rx, ry, fill } }
}

const GEO = computed(() => ({ eyeY: g.eyeY, eyeDX: g.eyeDX + (L.value.eyeSpacing ?? 0), boxW: g.eyeBox.w, boxH: g.eyeBox.h, size: L.value.eyeSize ?? 100 }))
const box: EyeBox = { cx: 0, cy: 0, ew: 0, eh: 0, cut0: 0, cut1: 0 }

function eye(side: number): Shape[] {
  const { eyeColor: fg, backgroundColor: bg, accentColor: accent } = L.value
  const t = theme.value
  const e = life.eyes[side < 0 ? 0 : 1]!
  const shape = e.shape
  const ring = shape === 'ring'
  const size = eyeSize[t]
  const style = eyeStyles[t]
  eyeBox(life, side, GEO.value, size.rx, size.ry, ring ? style[0] : 1024, ring ? style[1] : 1024, style[2], box)
  const { cx, cy, ew, eh, cut0, cut1 } = box
  const w = e.out[0]!
  const op = e.out[5]!
  const f = life.frame
  const z = GEO.value.size
  const round = L.value.eyeRoundness ?? null
  const out: Shape[] = []

  if (t === 'pixel') {
    const B = sized(PIXEL_EYE_BLOCK, z)
    if (shape === 'open' || ring) {
      const cols = Math.floor((ew * 2 + B / 2) / B)
      const rows = Math.max(1, Math.floor((eh * 2 + B / 2) / B))
      const x0 = cx - Math.floor((cols * B) / 2)
      const y0 = cy - Math.floor((rows * B) / 2)
      const span = cols * B
      const cut = cols < 4 || rows < 4 ? 0 : pixelCut(round)
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          if (cut && Math.min(r, rows - 1 - r) + Math.min(c, cols - 1 - c) < cut) continue
          if (ring && r > 0 && r < rows - 1 && c > 0 && c < cols - 1) continue
          // A block whose middle is under the lid is left out.
          if ((cut0 || cut1) && r * B + B / 2 < cut0 + Math.floor(((cut1 - cut0) * (c * B + B / 2)) / span)) continue
          out.push({ tag: 'rect', attrs: { x: x0 + c * B, y: y0 + r * B, width: B - 1, height: B - 1, fill: fg } })
        }
      return out
    }
    const s = pixelEyes[shape]
    const flip = shape === 'spiral' && side === 1 ? s.map((row) => row.split('').reverse().join('')) : s
    return sprite(flip, cx, cy, B, shape === 'heart' ? accent : fg)
  }

  if (shape === 'happy') {
    if (t === 'scanner') return arc(cx, cy + sized(8, z), (sized(34, z) * w) >> 10, squeezed(sized(16, z), op, 3), sized(8, z), true, fg)
    return arc(cx, cy + sized(happyArch.dy, z), (sized(happyArch.rx, z) * w) >> 10, squeezed(sized(happyArch.ry, z), op, 3), sized(happyArch.t, z), true, fg)
  }
  if (shape === 'closed') return t === 'scanner' ? arc(cx, cy + 2, (sized(34, z) * w) >> 10, squeezed(sized(10, z), op, 2), sized(6, z), false, fg) : arc(cx, cy + 4, (sized(26, z) * w) >> 10, squeezed(sized(12, z), op, 2), sized(7, z), false, fg)
  if (shape === 'heart') return heart(cx, cy, shrunk(sized(22, z) + (Math.floor(f / 5) % 4 === 0 ? 3 : 0), op), accent)
  if (shape === 'star') return [poly(starPoints(shrunk((sized(31, z) * w) >> 10, op)).map(([x, y]) => [cx + x, cy + y]), fg)]
  if (shape === 'spiral') {
    const turn = ((Math.floor(f / 3) % 4096) * 0.75 * side) % (Math.PI * 2)
    return [line(spiralPoints(turn, shrunk(sized(26, z), op)).map(([x, y]) => [cx + x, cy + y]), fg, 5)]
  }

  // Open eyes (and the wide "ring" eyes of surprise), drawn in the theme's own style.
  if (round !== null) {
    // Corners as round as the slider says, in the theme's own style.
    out.push(block(cx, cy, ew, eh, round, fg))
    if (t === 'scanner') {
      if (eh > 6) out.push(block(cx, cy, ew - 5, Math.max(1, eh - 7), round, mixHex(fg, '#ffffff', 0.55)))
    } else if (t !== 'anime' && ring && eh > 14) out.push(block(cx, cy, ew - 10, eh - 10, round, bg))
  } else if (t === 'classic') {
    out.push(ellipse(cx, cy, ew, eh, fg))
    if (ring && eh > 14) out.push(ellipse(cx, cy, ew - 10, eh - 10, bg))
  } else if (t === 'soft') {
    out.push(rrect(cx, cy, ew * 2, eh * 2, 20, fg))
    if (ring && eh > 14) out.push(rrect(cx, cy, ew * 2 - 20, eh * 2 - 20, 12, bg))
  } else if (t === 'scanner') {
    out.push(rrect(cx, cy, ew * 2, eh * 2, 10, fg))
    if (eh > 6) out.push(rrect(cx, cy, ew * 2 - 10, Math.max(2, eh * 2 - 14), 6, mixHex(fg, '#ffffff', 0.55)))
  }
  if (t === 'anime') {
    if (round === null) out.push(ellipse(cx, cy, ew, eh, fg))
    if (eh > 10) {
      out.push(ellipse(cx, cy + ((eh * 31 + 128) >> 8), (ew * 154 + 128) >> 8, (eh * 169 + 128) >> 8, mixHex(fg, '#000000', 0.5)))
      out.push(ellipse(cx - ((ew * 77 + 128) >> 8), cy - ((eh * 90 + 128) >> 8), ring ? 9 : 7, ring ? 9 : 7, '#ffffff'))
      out.push(ellipse(cx + ((ew * 77 + 128) >> 8), cy + ((eh * 82 + 128) >> 8), 3, 3, '#ffffff'))
    }
  }
  // The lid: a slice off the top in the background colour, as deep at each edge as the face asks.
  if (cut0 || cut1) {
    const top = cy - eh - 1
    out.push(poly([[cx - ew - 2, top], [cx + ew + 2, top], [cx + ew + 2, top + cut1], [cx - ew - 2, top + cut0]], bg))
  }
  return out
}

function cheeks(): Shape[] {
  const { accentColor: accent } = L.value
  return [-1, 1].map((side) => {
    const cx = 120 + side * (GEO.value.eyeDX + 22)
    const cy = g.eyeY + 42
    return theme.value === 'pixel' ? rrect(cx, cy, 16, 6, 0, accent) : ellipse(cx, cy, 11, 6, accent)
  })
}

function mouth(): Shape[] {
  const fg = L.value.eyeColor
  const f = life.frame
  let kind: string = mouthFor(theme.value, life.shownKey)
  let sub = 0
  // The mouth follows the voice; between words it rests (a face with no mouth keeps a small one).
  if (life.talk >= 0 && props.talkingMouth) {
    if (life.talk > 0) {
      kind = 'talk'
      sub = life.talk
    } else if (kind === 'none') kind = 'rest'
  }
  if (kind === 'none') return []
  if (kind === 'dots') sub = Math.floor(f / 4) % 3
  else if (kind === 'listen') sub = life.heard ? life.heard * 2 : Math.floor(f / 8) % 2
  if (theme.value === 'pixel') {
    if (kind === 'dots') return [0, 1, 2].map((i) => rrect(108 + i * 12, 186 - (i === sub ? 3 : 0), PIXEL_MOUTH_BLOCK - 1, PIXEL_MOUTH_BLOCK - 1, 0, fg))
    if (kind === 'talk' || kind === 'rest') return sprite(pixelTalk[kind === 'talk' ? sub : 0]!, 120, 186, PIXEL_MOUTH_BLOCK, fg)
    return sprite(pixelMouths[kind as keyof typeof pixelMouths], 120, 186, PIXEL_MOUTH_BLOCK, fg)
  }
  switch (kind) {
    case 'talk':
      // Open as far as the voice is loud: a pill for a murmur, a rounder and rounder O after that.
      return sub < 2 ? [rrect(120, 186, 20, 8, 4, fg)] : [ellipse(120, 186, 8 + 2 * sub, 3 * sub, fg), ellipse(120, 186, 4 + 2 * sub, 3 * sub - 4, L.value.backgroundColor)]
    case 'rest':
      return [rrect(120, 186, 16, 5, 2, fg)]
    case 'smile':
      return arc(120, 180, 18, 9, 5, false, fg)
    case 'grin':
      return [{ tag: 'path', attrs: { d: 'M 100 178 L 140 178 A 20 13 0 0 1 100 178 Z', fill: fg } }]
    case 'frown':
      return arc(120, 192, 16, 8, 5, true, fg)
    case 'o':
      return [ellipse(120, 186, 8, 9, fg), ellipse(120, 186, 4, 5, L.value.backgroundColor)]
    case 'dots':
      return [0, 1, 2].map((i) => ellipse(100 + i * 20, 186 + (i === sub ? -3 : 0), 5, 5, fg))
    case 'listen':
      // Wider while it hears something.
      return arc(120, 176, [26, 28, 30, 30, 33][sub]!, 9, 5, false, fg)
    case 'flat':
      return [rrect(120, 186, 30, 6, 3, fg)]
    case 'wave':
      return [line([-18, -12, -6, 0, 6, 12, 18].map((x, i) => [120 + x, 186 + (i % 2 ? -4 : 4)]), fg, 4)]
    case 'small':
      return arc(120, 182, 10, 6, 4, false, fg)
  }
  return []
}

const SWEAT = '#7cc8ff'
function extra(): Shape[] {
  const p = life.shown
  const fg = L.value.eyeColor
  const f = life.frame
  if (p.extra === 'zzz') {
    const count = Math.floor(f / 8) % 4
    const zs: [number, number, number][] = [[148, 48, 8], [162, 38, 10], [178, 26, 12]]
    return zs.slice(0, count).map(([x, y, s]) => line([[x, y], [x + s, y], [x, y + s], [x + s, y + s]], fg, 3))
  }
  if (p.extra === 'question') {
    const bob = Math.floor(f / 6) % 2 ? -2 : 0
    return [{ tag: 'text', attrs: { x: 174, y: 56 + bob, 'font-size': 34, 'font-weight': 800, 'font-family': 'ui-monospace, monospace', 'text-anchor': 'middle', fill: fg } }]
  }
  if (p.extra === 'sparkle') {
    const big = Math.floor(f / 5) % 2
    return [
      [158, 46, big ? 9 : 5],
      [184, 32, big ? 5 : 9],
    ].map(([x, y, r]) => poly([[x!, y! - r!], [x! + r! / 4, y! - r! / 4], [x! + r!, y!], [x! + r! / 4, y! + r! / 4], [x!, y! + r!], [x! - r! / 4, y! + r! / 4], [x! - r!, y!], [x! - r! / 4, y! - r! / 4]], L.value.accentColor))
  }
  if (p.extra === 'sweat') {
    const yy = 30 + (Math.floor(f / 3) % 9) * 2
    return [ellipse(176, yy + 4, 6, 6, SWEAT), poly([[170, yy + 3], [182, yy + 3], [176, yy - 9]], SWEAT)]
  }
  return []
}

const faceShapes = computed<Shape[]>(() => {
  // Worked out again whenever the face has moved on.
  void beat.value
  if (props.still && life.key !== props.expression) life.snap(props.expression)
  if (props.still) life.step(0)
  const p = life.shown
  return [...(p.cheeks ? cheeks() : []), ...eye(-1), ...eye(1), ...mouth(), ...extra()]
})

// A seasonal look: its bits, each a few dots, where they are right now (behind the eyes, as on the robot).
const bits = computed(() => {
  void beat.value
  const s = dressed.value
  if (!s) return []
  const at = [0, 0, 0]
  const out: { x: number; y: number; size: number; fill: string }[] = []
  for (const b of s.bits) {
    bitAt(b, life.t, at)
    const fill = b.color === 'eye' ? L.value.eyeColor : b.color === 'accent' ? L.value.accentColor : b.color
    b.frames[at[2]!]!.forEach((row, r) =>
      row.split('').forEach((ch, c) => {
        if (ch === '#') out.push({ x: at[0]! + c * b.scale, y: at[1]! + r * b.scale, size: b.scale, fill })
      }),
    )
  }
  return out
})
const glowOn = computed(() => true) // every theme glows now
// Cut-outs in the background colour (lids, the hole in a ring) are drawn crisp on top, outside the glow,
// so the glow doesn't outline them.
const glowing = computed(() => faceShapes.value.map((s, i) => ({ s, i })).filter(({ s }) => !glowOn.value || s.attrs.fill !== L.value.backgroundColor))
const cutouts = computed(() => faceShapes.value.map((s, i) => ({ s, i })).filter(({ s }) => glowOn.value && s.attrs.fill === L.value.backgroundColor))

const signalDots = computed(() =>
  signals.value.map((s) => {
    const [a, b] = edges[s.edge]!
    const A = nodes[a]!
    const B = nodes[b]!
    return { x1: A.x, y1: A.y, x: A.x + (B.x - A.x) * s.t, y: A.y + (B.y - A.y) * s.t }
  }),
)
</script>

<template>
  <svg viewBox="0 0 240 240" class="block size-full" role="img" :aria-label="thinking ? 'Thinking' : `Face: ${expression}`">
    <defs>
      <clipPath :id="`${uid}-round`"><circle cx="120" cy="120" r="120" /></clipPath>
      <filter :id="`${uid}-glow`" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="3" result="b" />
        <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
    </defs>
    <g :clip-path="`url(#${uid}-round)`">
      <rect width="240" height="240" :fill="L.backgroundColor" />

      <!-- A card: what it was asked for, laid out as firmware/face.py's show_card does -->
      <g v-if="cardRows" font-family="ui-monospace, monospace" font-weight="700" text-anchor="middle" :filter="glowOn ? `url(#${uid}-glow)` : undefined">
        <text v-for="(row, i) in cardRows" :key="i" x="120" :y="row.y" :font-size="row.size" :textLength="row.width" lengthAdjust="spacingAndGlyphs" :fill="row.title ? L.accentColor : L.eyeColor" class="whitespace-pre">{{ row.text }}</text>
      </g>

      <!-- Big text: the pairing code, or a short message -->
      <g v-else-if="text?.length" :fill="L.eyeColor" font-family="ui-monospace, monospace" font-weight="700" text-anchor="middle" :filter="glowOn ? `url(#${uid}-glow)` : undefined">
        <text
          v-for="(row, i) in text"
          :key="i"
          x="120"
          :y="120 - (text.length - 1) * 26 + i * 52 + 12"
          :font-size="i === text.length - 1 ? Math.min(44, Math.floor(330 / Math.max(1, row.length))) : 26"
          :opacity="i === text.length - 1 ? 1 : 0.65"
        >
          {{ row }}
        </text>
      </g>

      <!-- The AI at work: a little neural network with signals running through it -->
      <g v-else-if="thinking">
        <line v-for="([a, b], i) in edges" :key="`e${i}`" :x1="nodes[a]!.x" :y1="nodes[a]!.y" :x2="nodes[b]!.x" :y2="nodes[b]!.y" :stroke="L.neuralColor" stroke-opacity="0.28" stroke-width="1.2" />
        <g :filter="`url(#${uid}-glow)`">
          <g v-for="(s, i) in signalDots" :key="`s${i}`">
            <line :x1="s.x1" :y1="s.y1" :x2="s.x" :y2="s.y" :stroke="L.neuralColor" stroke-width="1.6" />
            <circle :cx="s.x" :cy="s.y" r="2.6" fill="#fff" fill-opacity="0.85" />
          </g>
          <g v-for="(n, i) in nodes" :key="`n${i}`">
            <circle :cx="n.x" :cy="n.y" :r="6 + glow[i]! / 2" :fill="glow[i] ? '#e4d5ff' : L.neuralColor" />
            <circle :cx="n.x" :cy="n.y" r="2.4" :fill="L.backgroundColor" />
          </g>
        </g>
      </g>

      <!-- The face -->
      <g v-else>
        <rect v-for="(b, i) in bits" :key="`b${i}`" :x="b.x" :y="b.y" :width="b.size" :height="b.size" :fill="b.fill" />
        <g :filter="glowOn ? `url(#${uid}-glow)` : undefined">
          <template v-for="{ s, i } in glowing" :key="i">
            <text v-if="s.tag === 'text'" v-bind="s.attrs">?</text>
            <component :is="s.tag" v-else v-bind="s.attrs" />
          </template>
        </g>
        <component :is="s.tag" v-for="{ s, i } in cutouts" :key="i" v-bind="s.attrs" />
      </g>
    </g>
  </svg>
</template>
