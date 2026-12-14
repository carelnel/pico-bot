<script setup lang="ts">
// The face on the robot's round screen, drawn from the same poses, themes and sizes (in the
// screen's own 240 x 240 pixels) as the firmware's face.py, so the preview is what the robot shows.
// Every part is built from the few shapes framebuf can draw too: ellipses, rounded boxes, polygons,
// thick arcs and lines.
import type { EyePose, FaceLook, FaceThemeKey } from '~~/shared/face'
import { cheeksFor, defaultLook, eyeSize, faceGeometry as g, mouthFor, PIXEL_EYE_BLOCK, PIXEL_MOUTH_BLOCK, pixelEyes, pixelMouths, poseFor, spiralPoints, starPoints } from '~~/shared/face'
import { mixHex } from '~~/shared/color'

const props = withDefaults(
  defineProps<{
    expression?: string
    look?: Partial<FaceLook> | null
    thinking?: boolean
    text?: string[] | null
    lookAround?: boolean
    blinkEvery?: number
    /** Freeze the animation (for small swatches in a list). */
    still?: boolean
  }>(),
  { expression: 'neutral', look: null, thinking: false, text: null, lookAround: true, blinkEvery: 4, still: false },
)

const L = computed<FaceLook>(() => ({ ...defaultLook, ...Object.fromEntries(Object.entries(props.look ?? {}).filter(([, v]) => v)) }))
const theme = computed<FaceThemeKey>(() => L.value.theme)
const uid = useId()

const open = ref(1)
const gaze = reactive({ x: 0, y: 0 })
const target = reactive({ x: 0, y: 0 })
const frame = ref(0)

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
let nextBlink = 0
let nextGlance = 0
let blinkStart = 0
const BLINK = [1, 0.55, 0.15, 0.08, 0.3, 0.7, 1]

function step(now: number) {
  raf = requestAnimationFrame(step)
  if (now - last < 40) return
  last = now
  frame.value++
  const p = poseFor(props.expression)
  if (props.blinkEvery > 0 && p.blink && now > nextBlink) {
    if (nextBlink) blinkStart = now
    nextBlink = now + props.blinkEvery * 1000 * (0.6 + Math.random() * 0.8)
  }
  const phase = Math.floor((now - blinkStart) / 40)
  open.value = blinkStart && phase >= 0 && phase < 7 ? BLINK[phase]! : 1
  if (p.gaze) {
    target.x = p.gaze[0]
    target.y = p.gaze[1]
  } else if (props.lookAround && now > nextGlance) {
    target.x = [-9, -5, 0, 0, 5, 9][Math.floor(Math.random() * 6)]!
    target.y = [-6, 0, 0, 4][Math.floor(Math.random() * 4)]!
    nextGlance = now + 1800 + Math.random() * 3200
  } else if (!props.lookAround) {
    target.x = 0
    target.y = 0
  }
  gaze.x += (target.x - gaze.x) * 0.35
  gaze.y += (target.y - gaze.y) * 0.35
  if (props.thinking) stepNeural()
}

// A new face pops in: the eyes start nearly shut and open into it, like the firmware.
watch(
  () => props.expression,
  () => {
    blinkStart = performance.now() - 3 * 40
    nextGlance = 0
  },
)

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
  if (!props.still) raf = requestAnimationFrame(step)
})
onBeforeUnmount(() => cancelAnimationFrame(raf))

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

/** The lid cut across the top of an open eye: a polygon in the background colour. */
function lidPoints(kind: EyePose['lid'], side: number, cx: number, cy: number, ew: number, eh: number): [number, number][] | null {
  if (!kind) return null
  const top = cy - eh - (theme.value === 'toon' ? 5 : 1)
  const x0 = cx - ew - 2
  const x1 = cx + ew + 2
  const cut = Math.round(2 * eh * (theme.value === 'scanner' ? 0.75 : 0.45))
  if (kind === 'flat') return [[x0, top], [x1, top], [x1, top + cut], [x0, top + cut]]
  const innerLow = kind === 'angry' ? side === -1 : side === 1
  return innerLow ? [[x0, top], [x1, top], [x1, top + cut]] : [[x0, top], [x1, top], [x0, top + cut]]
}

function eye(side: number, p: EyePose): Shape[] {
  const { eyeColor: fg, backgroundColor: bg, accentColor: accent } = L.value
  const t = theme.value
  const motion = poseFor(props.expression).motion
  const bounce = motion === 'bounce' ? [0, -2, -4, -2][Math.floor(frame.value / 3) % 4]! : 0
  const tremble = motion === 'tremble' ? (frame.value % 2 ? 1 : -1) : 0
  const cx = Math.round(120 + side * g.eyeDX + gaze.x + tremble)
  const cy = Math.round(g.eyeY + gaze.y + (p.dy ?? 0) + bounce)
  const w = p.w ?? 1
  const h = p.h ?? 1
  const size = eyeSize[t]
  const o = p.shape === 'open' || p.shape === 'ring' ? open.value : 1
  const out: Shape[] = []

  if (t === 'pixel') {
    const B = PIXEL_EYE_BLOCK
    if (p.shape === 'open' || p.shape === 'ring') {
      const cols = Math.round(5 * w * (p.shape === 'ring' ? 1.2 : 1))
      const rows = Math.max(1, Math.round(8 * h * o))
      const lid = lidPoints(p.lid, side, cx, cy, (cols * B) / 2, (rows * B) / 2)
      const x0 = Math.round(cx - (cols * B) / 2)
      const y0 = Math.round(cy - (rows * B) / 2)
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          if (p.shape === 'ring' && r > 0 && r < rows - 1 && c > 0 && c < cols - 1) continue
          const bx = x0 + c * B + B / 2
          const by = y0 + r * B + B / 2
          if (lid && insideLid(lid, bx, by)) continue
          out.push({ tag: 'rect', attrs: { x: x0 + c * B, y: y0 + r * B, width: B - 1, height: B - 1, fill: fg } })
        }
      return out
    }
    const s = pixelEyes[p.shape]
    const flip = p.shape === 'spiral' && side === 1 ? s.map((row) => row.split('').reverse().join('')) : s
    return sprite(flip, cx, cy, B, p.shape === 'heart' ? accent : fg)
  }

  if (p.shape === 'happy') {
    if (t === 'scanner') return arc(cx, cy + 8, 34 * w, 16, 8, true, fg)
    return arc(cx, cy + 10, 26 * w, 24, 12, true, fg)
  }
  if (p.shape === 'closed') return t === 'scanner' ? arc(cx, cy + 2, 34 * w, 10, 6, false, fg) : arc(cx, cy + 4, 26 * w, 12, 7, false, fg)
  if (p.shape === 'heart') {
    const beat = Math.floor(frame.value / 5) % 4 === 0 ? 3 : 0
    return heart(cx, cy, 22 + beat, accent)
  }
  if (p.shape === 'star') return [poly(starPoints(Math.round(31 * w)).map(([x, y]) => [cx + x, cy + y]), fg)]
  if (p.shape === 'spiral') {
    const turn = (Math.floor(frame.value / 3) * 0.75 * side) % (Math.PI * 2)
    return [line(spiralPoints(turn).map(([x, y]) => [cx + x, cy + y]), fg, 5)]
  }

  // Open eyes (and the wide "ring" eyes of surprise), drawn in the theme's own style.
  const ring = p.shape === 'ring'
  const ew = Math.round(size.rx * w * (ring && t !== 'classic' && t !== 'soft' ? 1.12 : 1))
  const eh = Math.max(2, Math.round(size.ry * h * o * (ring && t === 'scanner' ? 1.8 : ring && t !== 'classic' && t !== 'soft' ? 1.1 : 1)))
  if (t === 'classic') {
    out.push(ellipse(cx, cy, ew, eh, fg))
    if (ring && eh > 14) out.push(ellipse(cx, cy, ew - 10, eh - 10, bg))
  } else if (t === 'soft') {
    out.push(rrect(cx, cy, ew * 2, eh * 2, 20, fg))
    if (ring && eh > 14) out.push(rrect(cx, cy, ew * 2 - 20, eh * 2 - 20, 12, bg))
  } else if (t === 'scanner') {
    out.push(rrect(cx, cy, ew * 2, eh * 2, 10, fg))
    if (eh > 6) out.push(rrect(cx, cy, ew * 2 - 10, Math.max(2, eh * 2 - 14), 6, mixHex(fg, '#ffffff', 0.55)))
  } else if (t === 'toon') {
    out.push(ellipse(cx, cy, ew + 3, eh + 3, fg), ellipse(cx, cy, ew, eh, '#f7f7fb'))
    if (eh > 8) {
      // Big soft pupils with two shines: friendly, not staring.
      const prx = ring ? 13 : Math.round(ew * 0.62)
      const pry = Math.min(ring ? 14 : prx + 2, eh - 3)
      const px = cx + Math.round(gaze.x * 0.5)
      const py = cy + Math.round(gaze.y * 0.5) + 2
      out.push(ellipse(px, py, prx, pry, fg))
      if (pry > 8) out.push(ellipse(px - 6, py - 7, 6, 6, '#ffffff'), ellipse(px + 7, py + 6, 3, 3, '#ffffff'))
    }
  } else if (t === 'anime') {
    out.push(ellipse(cx, cy, ew, eh, fg))
    if (eh > 10) {
      out.push(ellipse(cx, cy + Math.round(eh * 0.12), Math.round(ew * 0.6), Math.round(eh * 0.66), mixHex(fg, '#000000', 0.5)))
      out.push(ellipse(cx - Math.round(ew * 0.3), cy - Math.round(eh * 0.35), ring ? 9 : 7, ring ? 9 : 7, '#ffffff'))
      out.push(ellipse(cx + Math.round(ew * 0.3), cy + Math.round(eh * 0.32), 3, 3, '#ffffff'))
    }
  }
  const lid = lidPoints(p.lid, side, cx, cy, ew, eh)
  if (lid) {
    out.push(poly(lid, bg))
    if (t === 'toon') {
      // A brow along the lid's edge.
      const edge = p.lid === 'flat' ? [lid[2]!, lid[3]!] : p.lid && lid[2]![0] === lid[1]![0] ? [lid[0]!, lid[2]!] : [lid[1]!, lid[2]!]
      out.push(line(edge, fg, 4))
    }
  }
  return out
}

function insideLid(pts: [number, number][], x: number, y: number): boolean {
  // Point in polygon (the lid is a triangle or a box).
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!
    const [xj, yj] = pts[j]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function cheeks(): Shape[] {
  const { accentColor: accent } = L.value
  return [-1, 1].map((side) => {
    const cx = 120 + side * g.eyeDX + side * 22
    const cy = g.eyeY + 42
    return theme.value === 'pixel' ? rrect(cx, cy, 16, 6, 0, accent) : ellipse(cx, cy, 11, 6, accent)
  })
}

function mouth(): Shape[] {
  const fg = L.value.eyeColor
  const kind = mouthFor(theme.value, props.expression)
  if (kind === 'none') return []
  if (theme.value === 'pixel') {
    if (kind === 'dots') {
      const lit = Math.floor(frame.value / 4) % 3
      return [0, 1, 2].map((i) => rrect(108 + i * 12, 186 - (i === lit ? 3 : 0), PIXEL_MOUTH_BLOCK - 1, PIXEL_MOUTH_BLOCK - 1, 0, fg))
    }
    return sprite(pixelMouths[kind], 120, 186, PIXEL_MOUTH_BLOCK, fg)
  }
  switch (kind) {
    case 'smile':
      return arc(120, 180, 18, 9, 5, false, fg)
    case 'grin':
      return [{ tag: 'path', attrs: { d: 'M 100 178 L 140 178 A 20 13 0 0 1 100 178 Z', fill: fg } }]
    case 'frown':
      return arc(120, 192, 16, 8, 5, true, fg)
    case 'o':
      return [ellipse(120, 186, 8, 9, fg), ellipse(120, 186, 4, 5, L.value.backgroundColor)]
    case 'dots': {
      const lit = Math.floor(frame.value / 4) % 3
      return [0, 1, 2].map((i) => ellipse(100 + i * 20, 186 + (i === lit ? -3 : 0), 5, 5, fg))
    }
    case 'listen': {
      const wide = Math.floor(frame.value / 6) % 2 ? 30 : 26
      return arc(120, 176, wide, 9, 5, false, fg)
    }
    case 'flat':
      return [rrect(120, 186, 30, 6, 3, fg)]
    case 'wave':
      return [line([-18, -12, -6, 0, 6, 12, 18].map((x, i) => [120 + x, 186 + (i % 2 ? -4 : 4)]), fg, 4)]
    case 'small':
      return arc(120, 182, 10, 6, 4, false, fg)
  }
}

const SWEAT = '#7cc8ff'
function extra(): Shape[] {
  const p = poseFor(props.expression)
  const fg = L.value.eyeColor
  const f = frame.value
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

const pose = computed(() => poseFor(props.expression))
const faceShapes = computed<Shape[]>(() => {
  // Read the animated values so this recomputes each frame.
  void frame.value
  void open.value
  const p = pose.value
  return [...(cheeksFor(theme.value, props.expression) ? cheeks() : []), ...eye(-1, p.left), ...eye(1, p.right), ...mouth(), ...extra()]
})
const glowOn = computed(() => theme.value !== 'toon')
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

      <!-- Big text: the pairing code, or a short message -->
      <g v-if="text?.length" :fill="L.eyeColor" font-family="ui-monospace, monospace" font-weight="700" text-anchor="middle" :filter="glowOn ? `url(#${uid}-glow)` : undefined">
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
