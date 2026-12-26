<script setup lang="ts">
import { Check, CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert, X } from '@lucide/vue'
import { cableSteps } from '~~/shared/cable'
import type { RobotSummary } from '~~/shared/protocol'

// What a robot on the cable is doing, in words: the road from power to paired, and what is wrong.
const cable = useCable()
const { heard, state } = cable
const icons = { good: CircleCheck, info: Info, warn: TriangleAlert, bad: CircleAlert }
const colours = { good: 'text-good', info: 'text-primary', warn: 'text-warn-text', bad: 'text-destructive' }
// The latest first; what went well is on the road already.
const shown = computed(() => heard.value.findings.filter((f) => !f.code && (f.tone === 'bad' || f.tone === 'warn' || f === heard.value.findings.at(-1))).reverse().slice(0, 4))
const next = computed(() => cableSteps.find((s) => !heard.value.reached.includes(s.key))?.key)

const { refresh } = useRobots()
const { load } = useSettings()
const pairing = ref(false)
async function pair() {
  const { code, robotId } = heard.value
  if (!code || !robotId) return
  pairing.value = true
  const robot = await api<RobotSummary>(`/api/discovery/${encodeURIComponent(robotId)}`, { method: 'POST', body: { code } })
  if (robot) {
    await Promise.all([load(), refresh()])
    useToast().good(`${robot.name} is paired! Say hello 👋`)
  }
  pairing.value = false
}
</script>

<template>
  <div class="space-y-4">
    <ol class="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2" aria-label="How far it is">
      <li v-for="s in cableSteps" :key="s.key" class="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold" :class="heard.stuck === s.key ? 'border-destructive/50 bg-destructive/10' : heard.reached.includes(s.key) ? 'border-good/40 bg-good/10' : 'text-muted-foreground'">
        <X v-if="heard.stuck === s.key" class="size-4 shrink-0 text-destructive" />
        <Check v-else-if="heard.reached.includes(s.key)" class="size-4 shrink-0 text-good" />
        <LoaderCircle v-else-if="next === s.key && state === 'watching' && heard.lines.length" class="size-4 shrink-0 animate-spin" />
        <span v-else class="size-4 shrink-0 rounded-full border-2" />
        {{ s.label }}
      </li>
    </ol>
    <div v-if="heard.code" class="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3">
      <span class="font-mono text-2xl font-extrabold tracking-[0.3em]">{{ heard.code }}</span>
      <p class="min-w-[10rem] flex-1 text-sm">Its face shows this code. The robot on your cable is the one in front of you, so there is nothing to type.</p>
      <Button v-if="heard.robotId" class="rounded-xl" :disabled="pairing" @click="pair"><LoaderCircle v-if="pairing" class="animate-spin" /><Check v-else /> Pair it</Button>
    </div>
    <ul v-if="shown.length" class="space-y-2" aria-live="polite">
      <li v-for="f in shown" :key="f.key" class="flex gap-3 rounded-2xl bg-muted/50 px-4 py-3 text-sm">
        <component :is="icons[f.tone]" class="size-5 shrink-0" :class="colours[f.tone]" />
        <div class="min-w-0">
          <p class="font-bold break-words">{{ f.title }}</p>
          <p v-if="f.advice" class="text-pretty break-words text-muted-foreground">{{ f.advice }} <NuxtLink v-if="f.help" :to="`/help#${f.help}`" class="font-semibold text-primary">More help</NuxtLink></p>
        </div>
      </li>
    </ul>
  </div>
</template>
