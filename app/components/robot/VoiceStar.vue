<script setup lang="ts">
import { Star } from '@lucide/vue'

/** Puts a voice on the shortlist, or takes it off. */
const props = withDefaults(defineProps<{ voice: string; speaker?: number; name: string }>(), { speaker: 0 })
const { starred, star } = useVoiceShortlist()
const on = computed(() => starred(props.voice, props.speaker))
</script>

<template>
  <button type="button" class="flex size-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-primary/15" :class="on ? 'text-primary' : 'text-muted-foreground hover:text-primary'" :aria-pressed="on" :aria-label="`${name} on the shortlist`" :title="on ? 'Take it off the shortlist' : 'Put it on the shortlist'" @click="star(voice, speaker, name)">
    <Star class="size-4" :class="on && 'fill-current'" />
  </button>
</template>
