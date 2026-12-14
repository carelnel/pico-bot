<script setup lang="ts">
// The whole robot as in the design mockups: round face in a soft square head, neck, body with the
// 8x8 chest matrix, stubby arms and feet. Arms and head move for gestures, like the servos would.
import type { CustomChestAnimation } from '~~/shared/chest'
import type { ClockOptions, ClockPalette } from '~~/shared/clock'
import type { FaceLook } from '~~/shared/face'
import type { RobotWeather } from '~~/shared/weather'
import { shellColor } from '~~/shared/shell'
import { startupTimeline } from '~~/shared/startup'

const props = withDefaults(
  defineProps<{
    expression?: string
    chest?: string
    thinking?: boolean
    text?: string[] | null
    look?: Partial<FaceLook> | null
    /** The colour of the printed body: a key from shared/shell.ts. */
    shell?: string | null
    chestColor?: string | null
    /** Drawn chest animations not saved yet (the studio). */
    chestCustom?: CustomChestAnimation[] | null
    /** Unsaved "temperature after the icon" for the chest's Current weather (the studio). */
    chestWeatherTemp?: boolean | null
    mono?: boolean
    gesture?: string | null
    lookAround?: boolean
    blinkEvery?: number
    size?: number
    offline?: boolean
    /** Show this clock face on the screen instead of the eyes. */
    clock?: { face: string; colors: ClockPalette; options: ClockOptions; timeZone?: string; weather?: RobotWeather | null } | null
    /** Change this number to play the power-on show (shared/startup.ts) once. */
    startup?: number
  }>(),
  { expression: 'neutral', chest: 'heartbeat', thinking: false, text: null, look: null, shell: null, chestColor: null, chestCustom: null, chestWeatherTemp: null, mono: false, gesture: null, lookAround: true, blinkEvery: 4, size: 320, offline: false, clock: null, startup: 0 },
)
const emit = defineEmits<{ startupDone: [] }>()

// Gestures: angles for the arms (0 = resting down) and the head's turn, stepped like the servos.
const arms = reactive({ left: 0, right: 0, head: 0 })
let gestureTimer: ReturnType<typeof setTimeout> | undefined
const sequences: Record<string, [number, number, number, number][]> = {
  // [left arm, right arm, head turn, ms]
  flap: [[55, 55, 0, 160], [0, 0, 0, 160], [55, 55, 0, 160], [0, 0, 0, 160], [55, 55, 0, 160], [0, 0, 0, 200]],
  wave: [[0, 110, 0, 300], [0, 80, 0, 180], [0, 110, 0, 180], [0, 80, 0, 180], [0, 110, 0, 180], [0, 0, 0, 400]],
  shake: [[0, 0, -12, 200], [0, 0, 12, 200], [0, 0, -12, 200], [0, 0, 12, 200], [0, 0, 0, 200]],
  look_left: [[0, 0, -16, 500]],
  look_right: [[0, 0, 16, 500]],
  dance: [[80, 0, -10, 250], [0, 80, 10, 250], [80, 0, -10, 250], [0, 80, 10, 250], [80, 0, -10, 250], [0, 0, 0, 300]],
  cheer: [[130, 130, 0, 250], [100, 100, 0, 150], [130, 130, 0, 150], [100, 100, 0, 150], [130, 130, 0, 150], [0, 0, 0, 400]],
  droop: [[-12, -12, 0, 900]],
  center: [[0, 0, 0, 500]],
}
const moveMs = ref(200)
function play(name: string | null | undefined) {
  clearTimeout(gestureTimer)
  const seq = name ? sequences[name] : undefined
  if (!seq) return
  let i = 0
  const next = () => {
    const [l, r, h, ms] = seq[i]!
    moveMs.value = ms
    Object.assign(arms, { left: l, right: r, head: h })
    i++
    if (i < seq.length) gestureTimer = setTimeout(next, ms)
  }
  next()
}
watch(() => props.gesture, play)
defineExpose({ play })
onBeforeUnmount(() => clearTimeout(gestureTimer))
// The power-on show: the startup screen, then happy eyes, with the chest's own startup animation.
const bootT = ref(-1)
let bootRaf = 0
watch(
  () => props.startup,
  (n) => {
    cancelAnimationFrame(bootRaf)
    if (!n) {
      bootT.value = -1
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      bootT.value = now - start
      if (bootT.value >= startupTimeline.end) {
        bootT.value = -1
        emit('startupDone')
        return
      }
      bootRaf = requestAnimationFrame(step)
    }
    bootT.value = 0
    bootRaf = requestAnimationFrame(step)
  },
)
onBeforeUnmount(() => cancelAnimationFrame(bootRaf))
const booting = computed(() => bootT.value >= 0)

const scale = computed(() => props.size / 320)
const shellC = computed(() => shellColor(props.shell))
const glowColor = computed(() => props.look?.eyeColor || '#93e3fb')
</script>

<template>
  <div class="relative select-none" :style="{ width: `${size}px`, height: `${size * 1.18}px` }">
    <div
      class="absolute top-0 left-0 origin-top-left"
      :style="{ width: '320px', height: '378px', transform: `scale(${scale})`, '--hi': shellC.hi, '--lo': shellC.lo, '--edge': shellC.edge, '--joint': shellC.joint }" :class="offline && 'opacity-60 grayscale-[0.4]'">
      <!-- base shadow -->
      <div class="absolute bottom-0 left-1/2 h-4 w-[210px] -translate-x-1/2 rounded-full bg-black/25 blur-[2px] dark:bg-black/50" />
      <!-- feet -->
      <div class="absolute bottom-3 left-[92px] h-8 w-[60px] rounded-xl bg-(--joint)" />
      <div class="absolute bottom-3 left-[168px] h-8 w-[60px] rounded-xl bg-(--joint)" />
      <!-- arms -->
      <div
        class="absolute top-[212px] left-[34px] h-[100px] w-[40px] origin-[20px_14px] rounded-full border-2 border-(--edge) bg-gradient-to-b from-(--hi) to-(--lo) ease-in-out"
        :style="{ transform: `rotate(${16 + arms.left}deg)`, transition: `transform ${moveMs}ms` }"
      />
      <div
        class="absolute top-[212px] right-[34px] h-[100px] w-[40px] origin-[20px_14px] rounded-full border-2 border-(--edge) bg-gradient-to-b from-(--hi) to-(--lo) ease-in-out"
        :style="{ transform: `rotate(${-16 - arms.right}deg)`, transition: `transform ${moveMs}ms` }"
      />
      <!-- body -->
      <div class="absolute top-[196px] left-1/2 h-[140px] w-[150px] -translate-x-1/2 rounded-[34px] border-2 border-(--edge) bg-gradient-to-b from-(--hi) to-(--lo) shadow-[inset_0_-8px_16px_rgb(0_0_0/0.12)]">
        <div class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-[#505058] bg-[#17181c] p-[9px] shadow-inner">
          <ChestMatrix :animation="booting ? 'startup' : chest" :color="booting ? null : chestColor" :custom="chestCustom" :weather-temp="chestWeatherTemp" :mono="mono" :dot="10" />
        </div>
      </div>
      <!-- neck -->
      <div class="absolute top-[176px] left-1/2 h-6 w-[40px] -translate-x-1/2 rounded-md bg-(--joint)" />
      <!-- head -->
      <div
        class="absolute top-0 left-1/2 h-[180px] w-[176px] rounded-[48px] border-2 border-(--edge) bg-gradient-to-b from-(--hi) to-(--lo) shadow-[inset_0_-10px_20px_rgb(0_0_0/0.12)] ease-in-out"
        :style="{ transform: `translateX(-50%) perspective(500px) rotateY(${arms.head}deg)`, transition: `transform ${moveMs}ms` }"
      >
        <div class="absolute top-1/2 left-1/2 size-[146px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full ring-4 ring-[#3a3a42]/60" :style="{ boxShadow: `0 0 24px -6px ${glowColor}66` }">
          <StartupFace v-if="booting && bootT < startupTimeline.hello" :t="bootT" :look="look" />
          <ClockFace v-else-if="clock && !booting" :face="clock.face" :colors="clock.colors" :options="clock.options" :time-zone="clock.timeZone" :weather="clock.weather" />
          <RobotFace
            v-else
            :expression="booting ? 'happy' : expression"
            :thinking="thinking && !booting"
            :text="booting ? null : text"
            :look="look"
            :look-around="lookAround"
            :blink-every="blinkEvery"
          />
        </div>
      </div>
    </div>
  </div>
</template>
