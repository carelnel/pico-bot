<script setup lang="ts">
// The volume over the face while the knob is turned: a ring of dots and the number, as the
// firmware's face.show_volume draws it (28 dots from the lower left, clockwise).
import type { FaceLook } from '~~/shared/face'
import { defaultLook } from '~~/shared/face'
import { mixHex } from '~~/shared/color'

const props = defineProps<{ level: number; muted: boolean; look?: Partial<FaceLook> | null }>()
const L = computed<FaceLook>(() => ({ ...defaultLook, ...Object.fromEntries(Object.entries(props.look ?? {}).filter(([, v]) => v)) }))
const dim = computed(() => mixHex(L.value.backgroundColor, L.value.eyeColor, 0.22))
const DOTS = 28
const lit = computed(() => (props.muted ? 0 : Math.floor((props.level * DOTS + 50) / 100)))
const dots = Array.from({ length: DOTS }, (_, i) => {
  const a = ((135 + i * 10) * Math.PI) / 180
  return { x: 120 + Math.trunc(98 * Math.cos(a)), y: 120 + Math.trunc(98 * Math.sin(a)) }
})
</script>

<template>
  <svg viewBox="0 0 240 240" class="block size-full" role="img" :aria-label="muted ? 'Sound off' : `Volume ${level}`">
    <rect width="240" height="240" :fill="L.backgroundColor" />
    <circle v-for="(d, i) in dots" :key="i" :cx="d.x" :cy="d.y" r="5" :fill="i < lit ? L.eyeColor : dim" />
    <text x="120" y="74" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" :font-size="muted ? 13 : 18" letter-spacing="2" :fill="muted ? L.accentColor : dim">{{ muted ? 'SOUND OFF' : 'VOLUME' }}</text>
    <text x="120" y="146" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" :font-size="muted ? 44 : 56" :fill="muted ? L.accentColor : L.eyeColor">{{ muted ? 'MUTE' : level }}</text>
  </svg>
</template>
