<script setup lang="ts">
// A clock face on the round screen, drawn from the same shape list the firmware's clock.py builds
// (shared/clock.ts), so what you pick here is what the robot shows. Ticks once a second.
import type { ClockOptions, ClockPalette, ClockTime } from '~~/shared/clock'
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

const label = computed(() => `${clockFace(props.face).label} clock, ${String(now.value.h).padStart(2, '0')}:${String(now.value.m).padStart(2, '0')}`)
</script>

<template>
  <ScreenShapes :shapes="shapes" :label="label" />
</template>
