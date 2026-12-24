<script setup lang="ts">
// The chest's 8x8 LEDs, playing the same frames the firmware gets in chest_frames.py.
import type { ChestAnimation, CustomChestAnimation } from '~~/shared/chest'
import { chestAnimation, frameDuration, SPEAKING_MS, speakingFrame } from '~~/shared/chest'
import { weatherChestAnimation } from '~~/shared/weather'

const props = withDefaults(
  defineProps<{
    animation?: string
    color?: string | null
    mono?: boolean
    dot?: number
    /** Drawn animations to look the key up in; the saved ones when left out. */
    custom?: CustomChestAnimation[] | null
    /** Play this exact animation instead (the chest editor's preview). */
    play?: ChestAnimation | null
    /** "Current weather": show the temperature after the icon (the saved setting when left out). */
    weatherTemp?: boolean | null
    /** While it talks: how far its mouth is open (0 to 4). The speaking bars stand as tall, like the robot's. */
    voice?: number | null
    /** While it listens: how much it hears (0 to 2), which picks the listening frame. */
    heard?: number | null
  }>(),
  { animation: 'heartbeat', color: null, mono: false, dot: 18, custom: null, play: null, weatherTemp: null, voice: null, heard: null },
)
const { settings } = useSettings()
// The real weather only: with no place set the robot shows a plain cloud, and so does this.
const { live: weather } = useWeather()

const index = ref(0)
let timer: ReturnType<typeof setTimeout> | undefined
// "Current weather" plays today's sky and then the temperature, like the robot does.
const anim = computed(() =>
  props.play ??
  (props.animation === 'weather'
    ? weatherChestAnimation(weather.value, props.weatherTemp ?? settings.value?.chest.weatherTemp ?? true)
    : chestAnimation(props.animation, props.custom ?? settings.value?.chest.custom ?? [])),
)
// A MAX7219 module only has red LEDs (the usual kind); a WS2812 panel shows each animation's colour.
// Current weather takes the colour of the sky it shows (sunny yellow, rain blue), like the robot.
const lit = computed(() => {
  if (props.mono) return '#ff3b30'
  if (props.animation === 'weather' && !props.play && weather.value) return settings.value?.chest.colors[weather.value.icon] || anim.value.color
  return props.color || anim.value.color
})

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const frames = anim.value.frames.length
    if (index.value + 1 < frames) index.value++
    else if (!anim.value.once) index.value = 0
    schedule()
  }, frameDuration(anim.value, index.value))
}
watch(
  () => [props.animation, props.play?.frames.length, anim.value.frames.length, anim.value.color],
  () => {
    if (index.value >= anim.value.frames.length) index.value = 0
    if (!props.play) index.value = 0
    schedule()
  },
)
onMounted(schedule)
onBeforeUnmount(() => clearTimeout(timer))

// The speaking bars keep their own beat while the voice sets their height.
const bars = ref(0)
let barTimer: ReturnType<typeof setInterval> | undefined
watch(
  () => props.voice !== null && props.animation === 'speaking',
  (on) => {
    clearInterval(barTimer)
    if (on) barTimer = setInterval(() => (bars.value += SPEAKING_MS), SPEAKING_MS)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(barTimer))

const cells = computed(() => {
  const live =
    props.voice !== null && props.animation === 'speaking' && !props.play
      ? speakingFrame(props.voice, bars.value)
      : props.heard !== null && props.animation === 'listening' && !props.play
        ? anim.value.frames[props.heard]
        : undefined
  const frame = live ?? anim.value.frames[index.value] ?? anim.value.frames[0]!
  return frame.flatMap((row, r) => row.split('').map((ch, c) => ({ key: r * 8 + c, on: ch === '#' })))
})
</script>

<template>
  <div class="grid" :style="{ gap: `${dot * 0.32}px`, gridTemplateColumns: `repeat(8, ${dot}px)` }" role="img" :aria-label="`Chest: ${anim.label}`">
    <span
      v-for="cell in cells"
      :key="cell.key"
      class="rounded-full transition-[background-color,box-shadow] duration-75"
      :style="{
        width: `${dot}px`,
        height: `${dot}px`,
        background: cell.on ? lit : '#2b2d33',
        boxShadow: cell.on ? `0 0 ${dot * 0.5}px ${lit}` : 'inset 0 1px 2px rgb(0 0 0 / 0.5)',
      }"
    />
  </div>
</template>
