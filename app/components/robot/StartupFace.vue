<script setup lang="ts">
// The first part of the power-on show on the round screen, `t` milliseconds in: the spark, the ring of
// dots filling clockwise, and the spark splitting into two eye-dots. The same numbers as the
// firmware's startup.py (shared/startup.ts); RobotPreview takes over with the happy eyes after that.
import type { FaceLook } from '~~/shared/face'
import { defaultLook } from '~~/shared/face'
import { mixHex } from '~~/shared/color'
import { ringDot, ringLit, sparkRadius, splitDots, startupRing as R, startupTimeline as T } from '~~/shared/startup'

const props = defineProps<{ t: number; look?: Partial<FaceLook> | null }>()

const L = computed<FaceLook>(() => ({ ...defaultLook, ...Object.fromEntries(Object.entries(props.look ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '')) }))
const halo = computed(() => mixHex(L.value.backgroundColor, L.value.eyeColor, 0.3))
const inner = computed(() => mixHex(L.value.eyeColor, '#ffffff', 0.55))

const ring = Array.from({ length: R.dots }, (_, i) => ringDot(i))
const lit = computed(() => (props.t < T.ringEnd ? ringLit(props.t) : 0))
const spark = computed(() => (props.t < T.ringEnd ? sparkRadius(props.t) : 0))
const split = computed(() => (props.t >= T.ringEnd ? splitDots(props.t, L.value.eyeSpacing) : null))
</script>

<template>
  <svg viewBox="0 0 240 240" class="block size-full" role="img" aria-label="Starting up">
    <rect width="240" height="240" :fill="L.backgroundColor" />
    <g v-if="spark > 0">
      <circle cx="120" cy="120" :r="spark + 4" :fill="halo" />
      <circle cx="120" cy="120" :r="spark" :fill="L.eyeColor" />
      <circle cx="120" cy="120" :r="Math.max(1, Math.floor(spark / 2))" :fill="inner" />
    </g>
    <g v-for="(p, i) in ring.slice(0, lit)" :key="i">
      <circle :cx="p[0]" :cy="p[1]" :r="R.dotRadius" :fill="L.eyeColor" />
      <circle v-if="i === lit - 1" :cx="p[0]" :cy="p[1]" :r="Math.max(1, Math.floor(R.dotRadius / 2))" :fill="inner" />
    </g>
    <g v-if="split">
      <circle v-for="s in [-1, 1]" :key="`h${s}`" :cx="120 + s * split[0]" :cy="split[1]" :r="split[2] + 4" :fill="halo" />
      <template v-for="s in [-1, 1]" :key="`d${s}`">
        <circle :cx="120 + s * split[0]" :cy="split[1]" :r="split[2]" :fill="L.eyeColor" />
        <circle :cx="120 + s * split[0]" :cy="split[1]" :r="Math.max(1, Math.floor(split[2] / 2))" :fill="inner" />
      </template>
    </g>
  </svg>
</template>
