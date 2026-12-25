<script setup lang="ts">
import { DIAL_MARKS, dialAmount, speedFigure } from '~~/shared/speedtest'

// The speed test's dial, as the robot draws it on its face (firmware/speed.py): a ring of dots that
// fills up to the speed, a needle, and the number underneath.
const props = withDefaults(defineProps<{ mbps: number; caption: string; uploading?: boolean; zero?: boolean; figure?: string; fg?: string; bg?: string; accent?: string; label?: string }>(), { uploading: false, zero: false, figure: undefined, fg: '#93e3fb', bg: '#0b0f18', accent: '#ff6b9a', label: 'Speed dial' })

const amount = computed(() => dialAmount(props.mbps))
const figure = computed(() => speedFigure(props.mbps))
// A figure given from outside (the ping, in milliseconds) is shown in white, as on the robot.
const color = computed(() => (props.figure !== undefined ? '#ffffff' : props.uploading ? props.accent : props.fg))
const DOTS = 37
const dots = computed(() => Array.from({ length: DOTS }, (_, i) => {
  const a = ((135 + (270 * i) / (DOTS - 1)) * Math.PI) / 180
  return { x: 120 + 110 * Math.cos(a), y: 120 + 110 * Math.sin(a), on: i < Math.round(amount.value * DOTS) }
}))
const marks = DIAL_MARKS.slice(1, -1).map((m, i) => {
  const a = ((135 + (270 * (i + 1)) / (DIAL_MARKS.length - 1)) * Math.PI) / 180
  return { label: String(m), x: 120 + 90 * Math.cos(a), y: 120 + 90 * Math.sin(a) }
})
</script>

<template>
  <svg viewBox="0 0 240 240" role="img" :aria-label="label">
    <circle cx="120" cy="120" r="120" :fill="bg" />
    <circle v-for="(d, i) in dots" :key="i" :cx="d.x" :cy="d.y" r="5" :fill="color" :opacity="d.on ? 1 : 0.2" />
    <text v-for="m in marks" :key="m.label" :x="m.x" :y="m.y + 4" text-anchor="middle" font-size="11" font-weight="700" :fill="fg" opacity="0.55">{{ m.label }}</text>
    <g class="needle" :style="{ transform: `rotate(${135 + 270 * amount}deg)` }">
      <polygon points="108,120 120,115 182,119 182,121 120,125" fill="#fff" />
    </g>
    <circle cx="120" cy="120" r="7" :fill="color" />
    <circle cx="120" cy="120" r="3" :fill="bg" />
    <text x="120" y="197" text-anchor="middle" font-size="34" font-weight="800" :fill="color" class="tabular-nums">{{ props.figure ?? (zero ? '0' : figure.figure) }}</text>
    <text x="120" y="214" text-anchor="middle" font-size="10" font-weight="700" letter-spacing="1" :fill="fg" opacity="0.55">{{ caption.toUpperCase() }}</text>
  </svg>
</template>

<style scoped>
.needle {
  transform-origin: 120px 120px;
  transition: transform 0.3s ease-out;
}
@media (prefers-reduced-motion: reduce) {
  .needle {
    transition: none;
  }
}
</style>
