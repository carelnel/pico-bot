<script setup lang="ts">
import { PartyPopper } from '@lucide/vue'
import { lookQuirks, quirkList } from '~~/shared/settings'

// Whether anything but you may change how it looks. One switch; what it covers only shows while it is on.
const follows = defineModel<boolean>('follows', { required: true })
const habits = defineModel<Record<string, boolean>>('habits', { required: true })
defineProps<{ alive: boolean }>()
const covered = quirkList.filter((q) => lookQuirks.includes(q.key))
</script>

<template>
  <Card class="gap-4 px-6">
    <div class="flex items-center gap-3">
      <div class="min-w-0 flex-1">
        <h2 class="text-lg font-extrabold">Let the day change its look</h2>
        <p class="text-sm text-muted-foreground">{{ follows ? 'On: its mood, the hour, birthdays and holidays go over the look you choose here.' : 'Off: it always wears the face and chest you choose here, on birthdays and holidays too.' }}</p>
      </div>
      <Switch v-model="follows" aria-label="Let the day change its look" />
    </div>
    <template v-if="follows">
      <p v-if="!alive" class="text-sm text-muted-foreground">“A life of its own” is off on <NuxtLink to="/quirks" class="font-semibold text-primary">Quirks &amp; habits</NuxtLink>, so of these only the seasonal looks show.</p>
      <ul class="grid gap-2 sm:grid-cols-2">
        <li v-for="q in covered" :key="q.key" class="flex items-start gap-3 rounded-xl border bg-background/40 px-3 py-3">
          <span class="text-xl leading-none" aria-hidden="true">{{ q.emoji }}</span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-bold">{{ q.label }}</p>
            <p class="text-xs text-muted-foreground">{{ q.blurb }}</p>
          </div>
          <Switch :model-value="habits[q.key] !== false" :aria-label="q.label" @update:model-value="habits = { ...habits, [q.key]: $event }" />
        </li>
        <li class="flex items-start gap-3 rounded-xl border bg-background/40 px-3 py-3">
          <PartyPopper class="size-5 shrink-0 text-primary" />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-bold">Seasonal looks</p>
            <p class="text-xs text-muted-foreground">Snow, hearts or confetti around the eyes. Set under <NuxtLink to="/studio#coming-alive" class="font-semibold text-primary">Coming alive</NuxtLink>.</p>
          </div>
        </li>
      </ul>
    </template>
  </Card>
</template>
