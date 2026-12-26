<script setup lang="ts">
// Something that runs for a while, on the round screen: the same shapes the robot draws (shared/ticker.ts).
import type { FaceLook } from '~~/shared/face'
import type { TickerCard } from '~~/shared/ticker'
import { tickerShapes, tickerTime } from '~~/shared/ticker'

const props = defineProps<{
  card: TickerCard
  /** When it began (a moment in ms). */
  began: number
  look?: Partial<FaceLook> | null
}>()
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => (timer = setInterval(() => (now.value = Date.now()), 100)))
onBeforeUnmount(() => clearInterval(timer))
// On hold it stands where it stood when it was handed over.
const held = ref(0)
watch(() => [props.card, props.began] as const, () => (held.value = Date.now() - props.began), { immediate: true })
const ms = computed(() => (props.card.paused ? held.value : Math.max(0, now.value - props.began)))
// (Only a new picture when it ticks, not ten times a second.)
const step = computed(() => Math.floor(ms.value / 250) * 250)
const shapes = computed(() => tickerShapes(props.card, step.value, { bg: props.look?.backgroundColor || '#0b0f18', fg: props.look?.eyeColor || '#93e3fb', accent: props.look?.accentColor || '#ff6b9a' }))
const names = { stopwatch: 'The stopwatch', timer: 'A timer', focus: 'A focus session', break: 'A break', count: 'Counting', breathe: 'Breathing along', music: 'Music that stops' }
const label = computed(() => `${names[props.card.kind]}${props.card.kind === 'timer' && props.card.label ? ` (${props.card.label.toLowerCase()})` : ''}${props.card.total && !['count', 'breathe'].includes(props.card.kind) ? ` of ${tickerTime(props.card.total)}` : ''}`)
</script>

<template>
  <ScreenShapes :shapes="shapes" :label="label" />
</template>
