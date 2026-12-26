<script setup lang="ts">
// The plain shapes a clock face, or the song that is playing, is made of (shared/clock.ts), drawn the
// way the robot's own screen shows them.
import type { ClockShape } from '~~/shared/clock'

defineProps<{ shapes: ClockShape[]; label: string }>()

function attrs(s: ClockShape): { tag: string; a: Record<string, string | number> } {
  switch (s[0]) {
    case 'e':
      return { tag: 'ellipse', a: { cx: s[1], cy: s[2], rx: Math.max(0.5, s[3] + 0.5), ry: Math.max(0.5, s[4] + 0.5), fill: s[5] } }
    case 'r':
      return { tag: 'rect', a: { x: s[1], y: s[2], width: s[3], height: s[4], fill: s[5] } }
    case 'p':
      return { tag: 'polygon', a: { points: s[1].map((p) => p.join(',')).join(' '), fill: s[2] } }
    case 'l':
      return {
        tag: 'polyline',
        a: { points: s[1].map((p) => p.join(',')).join(' '), stroke: s[3], 'stroke-width': s[2], fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      }
  }
}
const uid = useId()
</script>

<template>
  <svg viewBox="0 0 240 240" class="block size-full" role="img" :aria-label="label">
    <defs>
      <clipPath :id="`${uid}-round`"><circle cx="120" cy="120" r="120" /></clipPath>
    </defs>
    <g :clip-path="`url(#${uid}-round)`" shape-rendering="geometricPrecision">
      <component :is="attrs(s).tag" v-for="(s, i) in shapes" :key="i" v-bind="attrs(s).a" />
    </g>
  </svg>
</template>
