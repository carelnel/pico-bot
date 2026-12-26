<script setup lang="ts">
import { Check, Lightbulb, UserX } from '@lucide/vue'
import { ago, when } from '~/lib/time'
import type { Settings } from '~~/shared/settings'
import type { WakeEntry } from '~~/shared/wakeLog'
import { neededScore, wakeAdvice } from '~~/shared/wakeLog'

/** Every time the wake word fired, with "that wasn't me", and what that says about the sensitivity. */
const props = defineProps<{ robotId: string; name: string; /** As it is on the page now, saved or not. */ wake: Settings['wake'] }>()
const emit = defineEmits<{ sensitivity: [value: number] }>()
const entries = ref<WakeEntry[] | null>(null)
const load = async () => (entries.value = (await $fetch<WakeEntry[]>('/api/wake/log', { query: { robot: props.robotId } }).catch(() => null)) ?? entries.value)
usePoll(load, 5000)
const only = ref<'all' | 'silent' | 'false'>('all')
const more = ref(false)
const filtered = computed(() => (entries.value ?? []).filter((e) => (only.value === 'all' ? true : only.value === 'silent' ? e.heard === '' && !e.mark : e.mark === 'false')))
const shown = computed(() => filtered.value.slice(0, more.value ? 100 : 8))
const count = (what: 'silent' | 'false') => (entries.value ?? []).filter((e) => (what === 'silent' ? e.heard === '' && !e.mark : e.mark === 'false')).length
const word = computed(() => (props.wake.engine === 'whisper' ? props.wake.phrase : props.wake.model))
const advice = computed(() => wakeAdvice(entries.value ?? [], { engine: props.wake.engine, word: word.value, sensitivity: props.wake.sensitivity }))
const needed = computed(() => neededScore(props.wake.engine, props.wake.sensitivity))
const percent = (n: number) => `${Math.round(n * 100)}%`
async function mark(e: WakeEntry, to: 'false' | 'real') {
  const r = await api<WakeEntry>(`/api/wake/log/${e.id}`, { method: 'PUT', body: { mark: e.mark === to ? null : to } })
  if (r) entries.value = entries.value?.map((x) => (x.id === r.id ? r : x)) ?? null
}
async function clear() {
  if (!(await confirmIt({ title: 'Clear the list of wake-ups?', text: 'The advice on the sensitivity starts from nothing again.', yes: 'Clear it', danger: true }))) return
  if (await api('/api/wake/log', { method: 'DELETE', query: { robot: props.robotId } })) await load()
}
</script>

<template>
  <Card class="gap-4 px-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 flex-1 basis-64">
        <h2 class="text-lg font-extrabold">When it woke up</h2>
        <p class="text-sm text-muted-foreground">Every time {{ name }} thought it was called. Mark the ones that weren't you, here or by telling it “that wasn't me”, and it works out a better sensitivity.</p>
      </div>
      <Button v-if="entries?.length" variant="ghost" size="sm" class="rounded-full" @click="clear">Clear</Button>
    </div>

    <div v-if="advice.kind !== 'none'" class="flex flex-wrap items-center gap-3 rounded-2xl bg-primary/8 px-4 py-3 text-sm" aria-live="polite">
      <Lightbulb class="size-5 shrink-0 text-primary" />
      <template v-if="advice.kind === 'lower'">
        <p class="min-w-0 flex-1 basis-60"><strong>Turn the sensitivity down to {{ percent(advice.sensitivity) }}.</strong> That would have stopped {{ advice.stops }} of the {{ advice.falses }} false wake-ups, and {{ advice.keeps }} of the {{ advice.reals }} real ones would still have worked.</p>
        <Button size="sm" class="rounded-full" @click="emit('sensitivity', advice.sensitivity)">Set it to {{ percent(advice.sensitivity) }}</Button>
      </template>
      <p v-else-if="advice.kind === 'word'" class="min-w-0 flex-1"><strong>The slider won't solve this.</strong> The false ones sounded as much like the word as the real ones, so turning it down would also make it miss you. A longer or more unusual word helps more.</p>
      <p v-else class="min-w-0 flex-1">{{ advice.falses }} false {{ advice.falses === 1 ? 'one' : 'ones' }} marked so far. It needs at least two of those, and three real ones, to suggest a setting.</p>
    </div>

    <p v-if="entries && !entries.length" class="py-4 text-center text-sm text-muted-foreground">It hasn't woken up yet since this list was started.</p>
    <template v-else-if="entries">
      <Segmented v-model="only" size="sm" :options="[{ value: 'all', label: `All (${entries.length})` }, { value: 'silent', label: `Nobody spoke (${count('silent')})` }, { value: 'false', label: `Not you (${count('false')})` }]" aria-label="Which wake-ups" />
      <p v-if="!shown.length" class="py-2 text-sm text-muted-foreground">None.</p>
      <ul class="divide-y">
        <li v-for="e in shown" :key="e.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
          <div class="min-w-0 flex-1 basis-52">
            <p class="text-sm font-semibold break-words" :class="e.mark === 'false' && 'text-muted-foreground line-through'">{{ e.heard ? `“${e.heard}”` : e.heard === '' ? 'Nobody said anything after it' : 'Listening…' }}</p>
            <p class="text-xs text-muted-foreground"><span :title="when(e.at)">{{ ago(e.at) }}</span><template v-if="e.score !== null">, {{ percent(e.score) }} sure</template><template v-if="e.heardWord">, heard “{{ e.heardWord }}”</template></p>
          </div>
          <Button :variant="e.mark === 'false' ? 'default' : 'outline'" size="sm" class="rounded-full" :aria-pressed="e.mark === 'false'" @click="mark(e, 'false')"><UserX /> That wasn't me</Button>
          <Button v-if="!e.heard || e.mark" :variant="e.mark === 'real' ? 'default' : 'ghost'" size="sm" class="rounded-full" :aria-pressed="e.mark === 'real'" @click="mark(e, 'real')"><Check /> It was me</Button>
        </li>
      </ul>
      <Button v-if="filtered.length > 8" variant="ghost" size="sm" class="self-start rounded-full" @click="more = !more">{{ more ? 'Show fewer' : 'Show more' }}</Button>
      <p class="text-xs text-muted-foreground">It wakes at {{ percent(needed) }} sure with the sensitivity on this page. A wake-up after which something was said counts as real unless you say otherwise.</p>
    </template>
  </Card>
</template>
