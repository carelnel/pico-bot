<script setup lang="ts">
// A clock face on the round screen, drawn from the same shape list the firmware's clock.py builds
// (shared/clock.ts), so what you pick here is what the robot shows. Ticks once a second.
import type { ClockOptions, ClockPalette, ClockShape, ClockTime } from '~~/shared/clock'
import type { RobotWeather } from '~~/shared/weather'
import { clockFace, clockPalette, clockShapes, clockTime } from '~~/shared/clock'

const props = withDefaults(
  defineProps<{
    face?: string
    colors?: ClockPalette | null
    options?: Partial<ClockOptions>
    /** The robots' time zone ('' is this browser's). */
    timeZone?: string
    /** A fixed time (swatches, screenshots). */
    at?: ClockTime | null
    /** Draw once and stop. */
    still?: boolean
    /** The weather for the weather faces: the portal's current weather (or a sample) when left out. */
    weather?: RobotWeather | null
  }>(),
  { face: 'classic', colors: null, options: () => ({}), timeZone: '', at: null, still: false, weather: undefined },
)

const now = ref<ClockTime>(props.at ?? clockTime(props.timeZone || undefined))
let timer: ReturnType<typeof setInterval> | undefined
function tick() {
  if (!props.at) now.value = clockTime(props.timeZone || undefined)
}
onMounted(() => {
  tick()
  if (!props.still && !props.at) timer = setInterval(tick, 250)
})
onBeforeUnmount(() => clearInterval(timer))
watch(() => [props.timeZone, props.at], () => (now.value = props.at ?? clockTime(props.timeZone || undefined)))

const opts = computed<ClockOptions>(() => ({ hour24: true, showSeconds: true, showDate: true, ...props.options }))
const { shown: liveWeather } = useWeather()
const shapes = computed(() =>
  clockShapes(props.face, props.at ?? now.value, opts.value, props.colors ?? clockPalette(props.face, false, { eyeColor: '', backgroundColor: '', accentColor: '' }, opts.value.own), props.weather === undefined ? liveWeather.value : props.weather),
)

function attrs(s: ClockShape): { tag: string; a: Record<string, string | number> } {
  switch (s[0]) {
    case 'e':
      return { tag: 'ellipse', a: { cx: s[1], cy: s[2], rx: Math.max(0.5, s[3] + 0.5), ry: Math.max(0.5, s[4] + 0.5), fill: s[5] } }
    case 'r':
      return { tag: 'rect', a: { x: s[1], y: s[2], width: s[3], height: s[4], fill: s[5] } }
    case 'p':
      return { tag: 'polygon', a: { points: s[1].map((p) => p.join(',')).join(' '), fill: s[2] } }
    case 'l':
      return {
        tag: 'polyline',
        a: { points: s[1].map((p) => p.join(',')).join(' '), stroke: s[3], 'stroke-width': s[2], fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      }
  }
}
const uid = useId()
const label = computed(() => `${clockFace(props.face).label} clock, ${String(now.value.h).padStart(2, '0')}:${String(now.value.m).padStart(2, '0')}`)
</script>

<template>
  <svg viewBox="0 0 240 240" class="block size-full" role="img" :aria-label="label">
    <defs>
      <clipPath :id="`${uid}-round`"><circle cx="120" cy="120" r="120" /></clipPath>
    </defs>
    <g :clip-path="`url(#${uid}-round)`" shape-rendering="geometricPrecision">
      <component :is="attrs(s).tag" v-for="(s, i) in shapes" :key="i" v-bind="attrs(s).a" />
    </g>
  </svg>
</template>
