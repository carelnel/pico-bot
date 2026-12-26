<script setup lang="ts">
// When the robot shows on its face what is playing.
import { Music } from '@lucide/vue'
import type { FaceLook } from '~~/shared/face'
import { nowPlayingModes, playingCard } from '~~/shared/playing'
import type { Settings } from '~~/shared/settings'

const face = defineModel<Settings['face']>({ required: true })
defineProps<{ look: Partial<FaceLook> }>()
const sample = playingCard({ title: 'Sultans of Swing', artist: 'Dire Straits', duration: 348 })
</script>

<template>
  <Card class="gap-5 px-6">
    <div class="flex items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Music class="size-5" /></span>
      <div>
        <h2 class="text-lg font-extrabold">What's playing</h2>
        <p class="text-sm text-muted-foreground">The song and who it is by, with a ring that fills up as it goes.</p>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-6">
      <div class="mx-auto size-40 shrink-0 overflow-hidden rounded-full ring-4 ring-[#3a3a42]/60" :class="face.nowPlaying === 'off' && 'opacity-40'"><PlayingFace :card="sample" :at="134" :look="look" /></div>
      <div class="min-w-52 flex-1 space-y-4">
        <Field label="Show it on its face" :hint="nowPlayingModes.find((m) => m.key === face.nowPlaying)?.blurb">
          <Segmented v-model="face.nowPlaying" size="sm" :options="nowPlayingModes.map((m) => ({ value: m.key, label: m.label }))" />
        </Field>
        <Field v-if="face.nowPlaying !== 'off'" inline label="Also music it didn't start" hint="Spotify playing on any of your speakers, started from your phone.">
          <Switch v-model="face.nowPlayingAll" />
        </Field>
      </div>
    </div>
    <p class="text-xs text-muted-foreground">Ask "what's playing?" and it shows the song whatever you choose here. Where the music comes from is on <NuxtLink to="/music" class="font-semibold text-primary hover:underline">Music</NuxtLink>.</p>
  </Card>
</template>
