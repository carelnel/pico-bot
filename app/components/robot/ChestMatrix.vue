<script setup lang="ts">
// The chest's 8x8 LEDs, playing the same frames the firmware gets in chest_frames.py.
import type { ChestAnimation, CustomChestAnimation } from '~~/shared/chest'
import { chestAnimation, frameDuration } from '~~/shared/chest'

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
  }>(),
  { animation: 'heartbeat', color: null, mono: false, dot: 18, custom: null, play: null },
)
const { settings } = useSettings()

const index = ref(0)
let timer: ReturnType<typeof setTimeout> | undefined
const anim = computed(() => props.play ?? chestAnimation(props.animation, props.custom ?? settings.value?.chest.custom ?? []))
// A MAX7219 module only has red LEDs (the usual kind); a WS2812 panel shows each animation's colour.
const lit = computed(() => (props.mono ? '#ff3b30' : props.color || anim.value.color))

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
  () => [props.animation, props.play?.frames.length],
  () => {
    if (index.value >= anim.value.frames.length) index.value = 0
    if (!props.play) index.value = 0
    schedule()
  },
)
onMounted(schedule)
onBeforeUnmount(() => clearTimeout(timer))

const cells = computed(() => {
  const frame = anim.value.frames[index.value] ?? anim.value.frames[0]!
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
