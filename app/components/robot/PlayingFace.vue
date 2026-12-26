<script setup lang="ts">
// What's playing, on the round screen: the same shapes the robot draws (shared/playing.ts), once a second.
import type { FaceLook } from '~~/shared/face'
import type { PlayingCard } from '~~/shared/playing'
import { playingShapes } from '~~/shared/playing'

const props = defineProps<{
  card: PlayingCard
  /** When the song began (a moment in ms)... */
  began?: number
  /** ...or a fixed place in it, in seconds, for a picture that stands still. */
  at?: number
  look?: Partial<FaceLook> | null
}>()
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => props.at === undefined && (timer = setInterval(() => (now.value = Date.now()), 250)))
onBeforeUnmount(() => clearInterval(timer))
const at = computed(() => props.at ?? Math.max(0, Math.floor((now.value - (props.began ?? now.value)) / 1000)))
const shapes = computed(() => playingShapes(props.card, at.value, { bg: props.look?.backgroundColor || '#0b0f18', fg: props.look?.eyeColor || '#93e3fb', accent: props.look?.accentColor || '#ff6b9a' }))
const label = computed(() => `Now playing: ${props.card.title.join(' ')}${props.card.artist.length ? `, ${props.card.artist.join(' ')}` : ''}`)
</script>

<template>
  <ScreenShapes :shapes="shapes" :label="label" />
</template>
