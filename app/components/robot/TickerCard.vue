<script setup lang="ts">
// When the robot shows on its face that something is running: the stopwatch, a timer, a focus session.
import { Timer } from '@lucide/vue'
import type { FaceLook } from '~~/shared/face'
import type { Settings } from '~~/shared/settings'
import type { TickerCard } from '~~/shared/ticker'
import { tickerModes } from '~~/shared/ticker'

const face = defineModel<Settings['face']>({ required: true })
defineProps<{ look: Partial<FaceLook> }>()
/** What it looks like, one at a time: each starts somewhere in the middle. */
const samples: { key: string; label: string; card: TickerCard; at: number }[] = [
  { key: 'stopwatch', label: 'Stopwatch', card: { kind: 'stopwatch', label: '', total: 0 }, at: 42 },
  { key: 'timer', label: 'Timer', card: { kind: 'timer', label: 'PASTA', total: 600 }, at: 133 },
  { key: 'focus', label: 'Focus', card: { kind: 'focus', label: 'ROUND 2/4', total: 1500 }, at: 480 },
  { key: 'breathe', label: 'Breathing', card: { kind: 'breathe', label: '', total: 56 }, at: 8 },
]
const picked = ref('stopwatch')
const began = ref(0)
watch(picked, () => (began.value = Date.now() - sample.value.at * 1000))
const sample = computed(() => samples.find((s) => s.key === picked.value)!)
onMounted(() => (began.value = Date.now() - sample.value.at * 1000))
</script>

<template>
  <Card class="gap-5 px-6">
    <div class="flex items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Timer class="size-5" /></span>
      <div>
        <h2 class="text-lg font-extrabold">Timers and the stopwatch</h2>
        <p class="text-sm text-muted-foreground">Ticking away on its face while they run. Focus sessions, counting and breathing along too.</p>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-6">
      <div class="mx-auto size-40 shrink-0 overflow-hidden rounded-full ring-4 ring-[#3a3a42]/60" :class="face.ticker === 'off' && 'opacity-40'">
        <TickerFace v-if="began" :key="picked" :card="sample.card" :began="began" :look="look" />
      </div>
      <div class="min-w-52 flex-1 space-y-4">
        <Segmented v-model="picked" size="sm" :options="samples.map((s) => ({ value: s.key, label: s.label }))" aria-label="Which one to look at" />
        <Field label="Show them on its face" :hint="tickerModes.find((m) => m.key === face.ticker)?.blurb">
          <Segmented v-model="face.ticker" size="sm" :options="tickerModes.map((m) => ({ value: m.key, label: m.label }))" />
        </Field>
      </div>
    </div>
    <p class="text-xs text-muted-foreground">Try "start the stopwatch", "set a pasta timer for ten minutes" or "breathe with me". The minutes left on its chest are under <NuxtLink to="/sound" class="font-semibold text-primary hover:underline">Sound &amp; alerts</NuxtLink>.</p>
  </Card>
</template>
