<script setup lang="ts">
// The face on the robot's round screen, drawn with the same shapes and sizes (in the screen's own
// 240 x 240 pixels) as the firmware's face.py, so the preview is what the robot shows.
import { faceGeometry as g } from '~~/shared/face'

const props = withDefaults(
  defineProps<{
    expression?: string
    eyeColor?: string
    bgColor?: string
    neuralColor?: string
    thinking?: boolean
    text?: string[] | null
    lookAround?: boolean
    blinkEvery?: number
  }>(),
  { expression: 'neutral', eyeColor: '#93e3fb', bgColor: '#0b0f18', neuralColor: '#ab77ff', thinking: false, text: null, lookAround: true, blinkEvery: 4 },
)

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
let nextBlink = performance.now() + 2500
let nextGlance = performance.now() + 2000
let blinkStart = 0

function step(now: number) {
  raf = requestAnimationFrame(step)
  if (now - last < 40) return
  last = now
  frame.value++
  // Blinking: the same seven steps as the firmware.
  const blinkable = ['neutral', 'listening', 'surprised', 'thinking', 'angry', 'sad', 'wink', 'love'].includes(props.expression)
  if (props.blinkEvery > 0 && blinkable && now > nextBlink) {
    blinkStart = now
    nextBlink = now + props.blinkEvery * 1000 * (0.6 + Math.random() * 0.8)
  }
  const phase = Math.floor((now - blinkStart) / 40)
  open.value = blinkStart && phase < 7 ? [1, 0.55, 0.15, 0.08, 0.3, 0.7, 1][phase]! : 1
  if (props.lookAround && now > nextGlance) {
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

onMounted(() => (raf = requestAnimationFrame(step)))
onBeforeUnmount(() => cancelAnimationFrame(raf))

const eyes = computed(() =>
  [-1, 1].map((side) => ({ side, cx: 120 + side * g.eyeSpacing + gaze.x, cy: g.eyeY + gaze.y })),
)
const eyeH = computed(() => Math.max(6, g.eyeHeight * open.value))
const thinkingDot = computed(() => Math.floor(frame.value / 4) % 3)

function cutPoints(cx: number, cy: number, side: number, kind: 'angry' | 'sad') {
  const h = eyeH.value
  const top = cy - h / 2 - 1
  const x0 = cx - g.eyeWidth / 2 - 1
  const x1 = cx + g.eyeWidth / 2 + 1
  const cut = h * 0.45
  const innerLow = kind === 'angry' ? side === -1 : side === 1
  return innerLow ? `${x0},${top} ${x1},${top} ${x1},${top + cut}` : `${x0},${top} ${x1},${top} ${x0},${top + cut}`
}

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
      <clipPath id="face-round"><circle cx="120" cy="120" r="120" /></clipPath>
      <filter id="eye-glow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="3" result="b" />
        <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
    </defs>
    <g clip-path="url(#face-round)">
      <rect width="240" height="240" :fill="bgColor" />

      <!-- Big text: the pairing code, or a short message -->
      <g v-if="text?.length" :fill="eyeColor" font-family="ui-monospace, monospace" font-weight="700" text-anchor="middle" filter="url(#eye-glow)">
        <text v-for="(line, i) in text" :key="i" x="120" :y="120 - (text.length - 1) * 26 + i * 52 + 12" :font-size="i === text.length - 1 ? 44 : 26" :opacity="i === text.length - 1 ? 1 : 0.65">{{ line }}</text>
      </g>

      <!-- The AI at work: a little neural network with signals running through it -->
      <g v-else-if="thinking">
        <line v-for="([a, b], i) in edges" :key="`e${i}`" :x1="nodes[a]!.x" :y1="nodes[a]!.y" :x2="nodes[b]!.x" :y2="nodes[b]!.y" :stroke="neuralColor" stroke-opacity="0.28" stroke-width="1.2" />
        <g filter="url(#eye-glow)">
          <g v-for="(s, i) in signalDots" :key="`s${i}`">
            <line :x1="s.x1" :y1="s.y1" :x2="s.x" :y2="s.y" :stroke="neuralColor" stroke-width="1.6" />
            <circle :cx="s.x" :cy="s.y" r="2.6" fill="#fff" fill-opacity="0.85" />
          </g>
          <g v-for="(n, i) in nodes" :key="`n${i}`">
            <circle :cx="n.x" :cy="n.y" :r="6 + glow[i]! / 2" :fill="glow[i] ? '#e4d5ff' : neuralColor" />
            <circle :cx="n.x" :cy="n.y" r="2.4" :fill="bgColor" />
          </g>
        </g>
      </g>

      <!-- Eyes -->
      <g v-else :fill="eyeColor" :stroke="eyeColor" filter="url(#eye-glow)">
        <g v-for="e in eyes" :key="e.side">
          <path
            v-if="expression === 'happy' || (expression === 'wink' && e.side === 1)"
            :d="`M ${e.cx - 20} ${e.cy + 10} A 20 18 0 0 1 ${e.cx + 20} ${e.cy + 10}`"
            fill="none"
            stroke-width="12"
            stroke-linecap="round"
          />
          <path v-else-if="expression === 'sleepy'" :d="`M ${e.cx - 22} ${e.cy + 4} A 22 9 0 0 0 ${e.cx + 22} ${e.cy + 4}`" fill="none" stroke-width="7" stroke-linecap="round" />
          <ellipse v-else-if="expression === 'surprised'" :cx="e.cx" :cy="e.cy" rx="23" :ry="Math.max(3, 36 * open)" fill="none" stroke-width="10" />
          <path
            v-else-if="expression === 'love'"
            :transform="`translate(${e.cx} ${e.cy}) scale(${open > 0.5 ? 1 : 0.75})`"
            d="M 0 24 L -25 -4 A 13 13 0 0 1 0 -18 A 13 13 0 0 1 25 -4 Z"
            fill="#ff5c8a"
            stroke="none"
          />
          <rect v-else-if="expression === 'thinking' && e.side === 1" :x="e.cx - 22" :y="e.cy - 12 - Math.max(6, 44 * open) / 2" width="44" :height="Math.max(6, 44 * open)" rx="14" stroke="none" />
          <g v-else>
            <rect :x="e.cx - g.eyeWidth / 2" :y="e.cy - eyeH / 2" :width="g.eyeWidth" :height="eyeH" :rx="Math.min(g.eyeRadius, eyeH / 2)" stroke="none" />
            <polygon v-if="expression === 'angry' || expression === 'sad'" :points="cutPoints(e.cx, e.cy, e.side, expression)" :fill="bgColor" stroke="none" />
          </g>
        </g>
        <!-- Mouth area -->
        <g v-if="expression === 'thinking'" stroke="none">
          <circle v-for="i in 3" :key="i" :cx="100 + (i - 1) * 20" :cy="g.mouthY + (i - 1 === thinkingDot ? -3 : 0)" r="5" />
        </g>
        <path v-else-if="expression === 'listening'" :d="`M 92 ${g.mouthY - 12} A 28 9 0 0 0 148 ${g.mouthY - 12}`" fill="none" stroke-width="5" stroke-linecap="round" />
        <ellipse v-else-if="expression === 'surprised'" cx="120" :cy="g.mouthY" rx="6" ry="7" fill="none" stroke-width="4" />
      </g>
    </g>
  </svg>
</template>
