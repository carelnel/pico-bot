<script setup lang="ts">
// The virtual robot as a picture you can touch: the same drawing as everywhere else in the portal,
// showing what the robot's own program (app/lib/virtual/engine.ts) says is on its screen and chest.
// A click on its head is a pat; a long press is a long touch.
import type { ChestAnimation } from '~~/shared/chest'
import type { FaceLook } from '~~/shared/face'
import { clockFace } from '~~/shared/clock'

const props = withDefaults(defineProps<{ size?: number }>(), { size: 320 })
const { view, parts, status, pat, hold } = useVirtualRobot()
const { settings } = useSettings()

const look = computed(() => view.look as Partial<FaceLook> | null)
const clock = computed(() => {
  const c = view.clock
  if (view.screen !== 'clock' || !c) return null
  return { face: c.face, colors: c.colors ?? clockFace(c.face).colors, options: { hour24: c.hour24, showSeconds: c.showSeconds, showDate: c.showDate }, timeZone: settings.value?.clock.timeZone, weather: view.weather }
})
const off = computed(() => view.power === 'off')
// The same gesture twice in a row is still two gestures.
const picture = ref<{ play: (name: string) => void } | null>(null)
watch(() => view.gesture.n, () => picture.value?.play(view.gesture.name))
const scale = computed(() => props.size / 320)

// The head's own place in the drawing (RobotPreview): 176 wide, 180 tall, centred at the top.
let pressTimer: ReturnType<typeof setTimeout> | undefined
let held = false
function down() {
  held = false
  clearTimeout(pressTimer)
  pressTimer = setTimeout(() => {
    held = true
    hold()
  }, 650)
}
function up() {
  clearTimeout(pressTimer)
  if (!held) pat()
}
function leave() {
  clearTimeout(pressTimer)
}
onBeforeUnmount(() => clearTimeout(pressTimer))
</script>

<template>
  <div class="relative" :style="{ width: `${size}px`, height: `${size * 1.18}px` }">
    <RobotPreview
      ref="picture"
      :size="size"
      :expression="view.expression"
      :thinking="view.screen === 'neural'"
      :text="view.screen === 'text' ? view.text : null"
      :clock="clock"
      :look="look"
      :shell="(status?.robot?.overrides.shell as string) ?? settings?.face.shell"
      :chest="view.chest === '_matrix' ? 'off' : view.chest"
      :chest-play="(view.chestFrames as ChestAnimation | null)"
      :chest-color="view.chestColor"
      :mono="parts.chest === 'max7219'"
      :no-chest="parts.chest === 'none'"
      :arms-at="view.arms"
      :startup="view.boot"
      :brightness="view.brightness"
      :chest-brightness="view.chestBrightness"
      :volume="view.volumeRing"
      :dark="off"
      :look-around="view.mode === 'idle'"
    />
    <button
      v-if="!off && parts.touch"
      type="button"
      class="absolute cursor-pointer rounded-[30%] outline-offset-4 focus-visible:outline-2 focus-visible:outline-primary"
      :style="{ left: `${72 * scale}px`, top: 0, width: `${176 * scale}px`, height: `${180 * scale}px` }"
      aria-label="Pat its head. Hold to make it listen."
      title="Click to pat its head; hold to make it listen"
      @pointerdown.prevent="down"
      @pointerup.prevent="up"
      @pointerleave="leave"
      @pointercancel="leave"
      @keydown.enter.prevent="pat"
      @keydown.space.prevent="pat"
    />
  </div>
</template>
