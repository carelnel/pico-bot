<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import type { TalkTrace } from '~~/shared/why'
import { howIt, whySteps, whyTotal, whyWords } from '~~/shared/why'

/** Under a conversation: what it heard, who answered, and where the time went. */
const props = defineProps<{ why: TalkTrace; heard: string }>()
const open = ref(false)
const steps = computed(() => whySteps(props.why))
const total = computed(() => whyTotal(props.why))
const seconds = (ms: number) => (ms < 950 ? `${(ms / 1000).toFixed(2)} s` : `${(ms / 1000).toFixed(1)} s`)
const cents = computed(() => (props.why.ai?.cents ? (props.why.ai.cents < 0.1 ? 'less than a tenth of a cent' : `${props.why.ai.cents.toFixed(1)} cents`) : ''))
</script>

<template>
  <div class="text-center">
    <button type="button" class="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10" :aria-expanded="open" @click="open = !open"><ChevronDown class="size-3.5 transition-transform" :class="open && 'rotate-180'" /> Why this answer?</button>
    <div v-if="open" class="mt-1 space-y-3 rounded-2xl border bg-background/40 px-4 py-3 text-left text-sm">
      <dl class="grid gap-2">
        <div>
          <dt class="text-xs text-muted-foreground">What it heard</dt>
          <dd class="break-words">“{{ heard }}”<template v-if="why.understoodAs">, read as “{{ why.understoodAs }}” after your corrections</template></dd>
          <dd v-if="howIt(why)" class="text-xs text-muted-foreground">{{ howIt(why) }}.</dd>
        </div>
        <div>
          <dt class="text-xs text-muted-foreground">Who answered</dt>
          <dd>{{ whyWords(why) }}<template v-if="cents"> It cost {{ cents }}.</template></dd>
        </div>
      </dl>
      <div v-if="steps.length">
        <p class="text-xs text-muted-foreground">Where the time went: {{ seconds(total) }} {{ why.how === 'typed' ? 'until it could speak' : 'after you stopped talking' }}</p>
        <ul class="mt-1.5 space-y-1.5">
          <li v-for="s in steps" :key="s.label">
            <div class="flex justify-between gap-3 text-xs" :class="s.slowest && 'font-bold'"><span>{{ s.label }}</span><span class="shrink-0 tabular-nums">{{ seconds(s.ms) }}</span></div>
            <div class="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted"><div class="h-full rounded-full" :class="s.slowest ? 'bg-primary' : 'bg-primary/40'" :style="{ width: `${total ? Math.max(1, (s.ms / total) * 100) : 0}%` }" /></div>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>
