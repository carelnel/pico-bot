<script setup lang="ts">
// A drawing that goes with an answer, on the round screen: the same shapes the robot draws (shared/sketch.ts).
import type { FaceLook } from '~~/shared/face'
import type { Sketch } from '~~/shared/sketch'
import { SKETCH_MS, sketchShapes, sketchStep, sketchWords } from '~~/shared/sketch'

const props = defineProps<{ sketch: Sketch; look?: Partial<FaceLook> | null }>()
const ms = ref(0)
let began = 0
let timer: ReturnType<typeof setInterval> | undefined
function start() {
  began = Date.now()
  ms.value = 0
}
watch(() => props.sketch, start)
onMounted(() => {
  start()
  timer = setInterval(() => (ms.value = Date.now() - began), 60)
})
onBeforeUnmount(() => clearInterval(timer))
// (Only a new picture when it moves.)
const step = computed(() => sketchStep(props.sketch, ms.value))
const shapes = computed(() => sketchShapes(props.sketch, step.value * SKETCH_MS, { bg: props.look?.backgroundColor || '#0b0f18', fg: props.look?.eyeColor || '#93e3fb', accent: props.look?.accentColor || '#ff6b9a' }))
</script>

<template>
  <ScreenShapes :shapes="shapes" :label="sketchWords(sketch)" />
</template>
