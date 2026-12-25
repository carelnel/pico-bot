<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
// A bar per day (or per anything): one series in the theme's colour, a tooltip on hover, and the
// same numbers as a table for anyone who can't use the picture.
const props = withDefaults(defineProps<{ points: { label: string; value: number; tip?: string }[]; unit?: string; height?: number; format?: (n: number) => string }>(), { unit: '', height: 180, format: undefined })
const fmt = (n: number) => (props.format ? props.format(n) : `${Math.round(n * 10) / 10}${props.unit ? ` ${props.unit}` : ''}`)
// Drawn at the width it is shown at (up to 720), so the axis labels stay readable on a phone
// instead of shrinking with the picture.
const box = ref<HTMLElement>()
const { width: boxWidth } = useElementSize(box)
const W = computed(() => Math.max(260, Math.min(720, Math.round(boxWidth.value) || 720)))
const pad = { l: 36, r: 8, t: 10, b: 22 }
const top = computed(() => {
  const m = Math.max(1, ...props.points.map((p) => p.value))
  // A round number a little above the tallest bar.
  const step = 10 ** Math.floor(Math.log10(m))
  return Math.ceil(m / step) * step <= m * 2 ? Math.ceil(m / step) * step : Math.ceil(m / (step / 2)) * (step / 2)
})
const slot = computed(() => (W.value - pad.l - pad.r) / Math.max(1, props.points.length))
const barW = computed(() => Math.max(2, Math.min(28, slot.value - 2)))
const y = (v: number) => pad.t + (props.height - pad.t - pad.b) * (1 - v / top.value)
const base = computed(() => props.height - pad.b)
// As many labels as fit: about one every 80 px.
const every = computed(() => Math.ceil(props.points.length / Math.max(3, Math.floor(W.value / 80))))
const hover = ref<number | null>(null)
const table = ref(false)
function bar(i: number, v: number) {
  const x = pad.l + i * slot.value + (slot.value - barW.value) / 2
  const h = Math.max(0, base.value - y(v))
  const r = Math.min(4, barW.value / 2, h)
  // Rounded at the data end, square on the baseline.
  return `M${x},${base.value} V${base.value - h + r} Q${x},${base.value - h} ${x + r},${base.value - h} H${x + barW.value - r} Q${x + barW.value},${base.value - h} ${x + barW.value},${base.value - h + r} V${base.value} Z`
}
</script>

<template>
  <div ref="box" class="relative">
    <svg :viewBox="`0 0 ${W} ${height}`" class="w-full" role="img" :aria-label="`Bar chart, ${points.length} values`" @pointerleave="hover = null">
      <g v-for="g in [0, 0.5, 1]" :key="g">
        <line :x1="pad.l" :x2="W - pad.r" :y1="y(top * g)" :y2="y(top * g)" class="stroke-border" :stroke-dasharray="g ? '3 4' : undefined" />
        <text :x="pad.l - 6" :y="y(top * g) + 4" text-anchor="end" class="fill-muted-foreground text-[11px]">{{ format ? format(top * g) : Math.round(top * g * 10) / 10 }}</text>
      </g>
      <g v-for="(p, i) in points" :key="i">
        <path v-if="p.value > 0" :d="bar(i, p.value)" class="fill-primary transition-opacity" :class="hover !== null && hover !== i ? 'opacity-40' : ''" />
        <rect :x="pad.l + i * slot" :y="pad.t" :width="slot" :height="height - pad.t - pad.b" fill="transparent" @pointerenter="hover = i" @pointerdown="hover = i" />
        <text v-if="i % every === 0" :x="pad.l + i * slot + slot / 2" :y="height - 6" text-anchor="middle" class="fill-muted-foreground text-[11px]">{{ p.label }}</text>
      </g>
    </svg>
    <div v-if="hover !== null && points[hover]" class="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap shadow-lg" :style="{ left: `${((pad.l + hover * slot + slot / 2) / W) * 100}%` }">
      <span class="font-bold">{{ fmt(points[hover]!.value) }}</span> <span class="text-muted-foreground">{{ points[hover]!.tip ?? points[hover]!.label }}</span>
    </div>
    <button type="button" class="mt-1 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground" @click="table = !table">{{ table ? 'Hide the table' : 'Show as a table' }}</button>
    <div v-if="table" class="mt-2 max-h-56 overflow-auto rounded-xl bg-background/40 p-2">
      <table class="w-full text-xs"><tbody><tr v-for="(p, i) in points" :key="i" class="border-b border-border/40 last:border-0"><td class="py-1 text-muted-foreground">{{ p.tip ?? p.label }}</td><td class="py-1 text-right font-semibold tabular-nums">{{ fmt(p.value) }}</td></tr></tbody></table>
    </div>
  </div>
</template>
