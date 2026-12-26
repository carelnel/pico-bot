<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
// One measurement over time: a thin line in the theme's colour, a crosshair with the value under
// the pointer, and gaps where there was nothing to measure (the robot was off).
const props = withDefaults(defineProps<{ points: { at: number; value: number | null }[]; unit?: string; height?: number; format?: (n: number) => string; floor?: number; gapMs?: number; /** Said when there is too little to draw. */ empty?: string; /** What the chart is, for a screen reader. */ label?: string }>(), { unit: '', height: 160, format: undefined, floor: undefined, gapMs: 16 * 60_000, empty: 'Not enough measurements yet. One is taken every five minutes while the robot is on.', label: 'Line chart over time' })
const fmt = (n: number) => (props.format ? props.format(n) : `${Math.round(n * 10) / 10}${props.unit ? ` ${props.unit}` : ''}`)
// Drawn at the width it is shown at (up to 720), so the axis labels stay readable on a phone
// instead of shrinking with the picture.
const box = ref<HTMLElement>()
const { width: boxWidth } = useElementSize(box)
const W = computed(() => Math.max(260, Math.min(720, Math.round(boxWidth.value) || 720)))
const pad = { l: 46, r: 10, t: 10, b: 22 }
const real = computed(() => props.points.filter((p) => p.value !== null) as { at: number; value: number }[])
const range = computed(() => {
  const vs = real.value.map((p) => p.value)
  let lo = props.floor ?? Math.min(...vs)
  let hi = Math.max(...vs)
  if (!vs.length) return { lo: 0, hi: 1 }
  if (hi === lo) { hi += 1; lo -= props.floor === undefined ? 1 : 0 }
  const margin = (hi - lo) * 0.1
  return { lo: props.floor ?? lo - margin, hi: hi + margin }
})
const span = computed(() => {
  const a = real.value[0]?.at ?? 0
  const b = real.value[real.value.length - 1]?.at ?? 1
  return { a, b: b === a ? a + 1 : b }
})
const x = (at: number) => pad.l + ((at - span.value.a) / (span.value.b - span.value.a)) * (W.value - pad.l - pad.r)
const y = (v: number) => pad.t + (props.height - pad.t - pad.b) * (1 - (v - range.value.lo) / (range.value.hi - range.value.lo))
const path = computed(() => {
  let d = ''
  let last: number | null = null
  for (const p of real.value) {
    d += `${last === null || p.at - last > props.gapMs ? 'M' : 'L'}${x(p.at).toFixed(1)},${y(p.value).toFixed(1)} `
    last = p.at
  }
  return d
})
const ticks = computed(() => [0, 0.5, 1].map((g) => range.value.lo + (range.value.hi - range.value.lo) * g))
const long = computed(() => span.value.b - span.value.a > 36 * 3600_000)
/** Over weeks the day is what matters, and weekdays would repeat. */
const weeks = computed(() => span.value.b - span.value.a > 8 * 86400_000)
const timeLabel = (at: number) => new Date(at).toLocaleString(undefined, weeks.value ? { day: 'numeric', month: 'short' } : long.value ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })
const axis = computed(() => (W.value < 460 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((g) => span.value.a + (span.value.b - span.value.a) * g))
const hover = ref<{ at: number; value: number } | null>(null)
function move(e: PointerEvent) {
  const box = (e.currentTarget as SVGElement).getBoundingClientRect()
  const at = span.value.a + (((e.clientX - box.left) / box.width) * W.value - pad.l) / (W.value - pad.l - pad.r) * (span.value.b - span.value.a)
  let best: { at: number; value: number } | null = null
  for (const p of real.value) if (!best || Math.abs(p.at - at) < Math.abs(best.at - at)) best = p
  hover.value = best
}
</script>

<template>
  <div ref="box" class="relative">
    <p v-if="real.length < 2" class="rounded-xl bg-background/40 px-4 py-6 text-center text-sm text-muted-foreground">{{ empty }}</p>
    <template v-else>
      <svg :viewBox="`0 0 ${W} ${height}`" class="w-full touch-pan-y" role="img" :aria-label="label" @pointerdown="move" @pointermove="move" @pointerleave="hover = null">
        <g v-for="(t, i) in ticks" :key="i">
          <line :x1="pad.l" :x2="W - pad.r" :y1="y(t)" :y2="y(t)" class="stroke-border" :stroke-dasharray="i ? '3 4' : undefined" />
          <text :x="pad.l - 6" :y="y(t) + 4" text-anchor="end" class="fill-muted-foreground text-[11px]">{{ format ? format(t) : Math.round(t) }}</text>
        </g>
        <text v-for="(a, i) in axis" :key="`x${i}`" :x="x(a)" :y="height - 6" :text-anchor="i === 0 ? 'start' : i === axis.length - 1 ? 'end' : 'middle'" class="fill-muted-foreground text-[11px]">{{ timeLabel(a) }}</text>
        <path :d="path" fill="none" class="stroke-primary" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        <g v-if="hover">
          <line :x1="x(hover.at)" :x2="x(hover.at)" :y1="pad.t" :y2="height - pad.b" class="stroke-muted-foreground/50" />
          <circle :cx="x(hover.at)" :cy="y(hover.value)" r="4.5" class="fill-primary stroke-card" stroke-width="2" />
        </g>
      </svg>
      <div v-if="hover" class="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap shadow-lg" :style="{ left: `${Math.min(88, Math.max(12, (x(hover.at) / W) * 100))}%` }">
        <span class="font-bold">{{ fmt(hover.value) }}</span> <span class="text-muted-foreground">{{ new Date(hover.at).toLocaleString(undefined, { weekday: 'short', ...(weeks ? { day: 'numeric', month: 'short' } : {}), hour: '2-digit', minute: '2-digit' }) }}</span>
      </div>
    </template>
  </div>
</template>
