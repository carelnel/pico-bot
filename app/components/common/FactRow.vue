<script setup lang="ts">
// One fact on the Memory page: its date picked out, when that comes round, a switch for being
// reminded, and what the robot already said about it. The pencil opens everything for changing.
import { BellRing, CalendarHeart, Check, CircleDashed, Minus, Pencil, Trash2, X } from '@lucide/vue'
import type { FactDate, Topic } from '~~/shared/facts'
import { daysIn, monthLabel, topics } from '~~/shared/facts'
import type { Fact } from '~/lib/facts'
import { aroundDate, comingYear, dateWords, nextWords, toldSteps } from '~/lib/facts'

const props = defineProps<{ fact: Fact; stages: { week: boolean; before: boolean; day: boolean }; lit?: boolean }>()
const emit = defineEmits<{ changed: []; remove: [] }>()

const pieces = computed(() => aroundDate(props.fact))
const steps = computed(() => toldSteps(props.fact, props.stages))
const unanswered = computed(() => steps.value?.some((s) => s.state === 'said') ?? false)

const root = ref<HTMLElement>()
watch(() => props.lit, (on) => on && nextTick(() => root.value?.scrollIntoView({ block: 'center' })), { immediate: true })

async function put(body: Record<string, unknown>) {
  const ok = await api(`/api/memories/${props.fact.id}`, { method: 'PUT', body })
  emit('changed')
  return ok
}
async function gotIt() {
  await api(`/api/memories/${props.fact.id}/seen`, { method: 'POST' })
  emit('changed')
}

// --- changing it ----------------------------------------------------------------------------------
const editing = ref(false)
const text = ref('')
const topic = ref<Topic>('other')
const month = ref(0)
const day = ref(0)
const year = ref<number | string>('')
const repeat = ref<FactDate['repeat']>('yearly')
let before = ''
const dateNow = (): FactDate | null => (month.value
  ? { month: month.value, day: day.value || null, year: Number(year.value) || (repeat.value === 'once' ? comingYear(month.value, day.value || daysIn(month.value, null)) : null), repeat: repeat.value }
  : null)

function edit() {
  const d = props.fact.date
  text.value = props.fact.text
  topic.value = props.fact.topic
  month.value = d?.month ?? 0
  day.value = d?.day ?? 0
  year.value = d?.year ?? ''
  repeat.value = d?.repeat ?? 'yearly'
  before = JSON.stringify(dateNow())
  editing.value = true
}
const monthLength = computed(() => (month.value ? daysIn(month.value, null) : 31))
watch(monthLength, (n) => day.value > n && (day.value = n))
async function save() {
  const date = dateNow()
  // Only what was changed: new words with another date in them move the date by themselves.
  const ok = await put({
    ...(text.value.trim() !== props.fact.text && { text: text.value }),
    ...(topic.value !== props.fact.topic && { topic: topic.value }),
    ...(JSON.stringify(date) !== before && { date }),
  })
  if (ok) editing.value = false
}
const look = { seen: 'bg-good/15 text-good', said: 'bg-warn/20 text-foreground', waiting: 'bg-muted text-muted-foreground', skipped: 'bg-muted text-muted-foreground opacity-60' }
const icon = { seen: Check, said: BellRing, waiting: CircleDashed, skipped: Minus }
</script>

<template>
  <li ref="root" class="rounded-xl border bg-background/40 px-3 py-2 transition-shadow" :class="lit && 'ring-2 ring-primary'">
    <form v-if="editing" class="space-y-3 py-1" @submit.prevent="save" @keydown.esc="editing = false">
      <Input v-model="text" maxlength="300" aria-label="What it should remember" />
      <div class="grid gap-3 sm:grid-cols-[2fr_3fr]">
        <Field label="Category">
          <Select v-model="topic"><option v-for="t in topics" :key="t.key" :value="t.key">{{ t.label }}</option></Select>
        </Field>
        <Field label="Date">
          <div class="flex gap-2">
            <Select v-if="month" v-model="day" class="w-20 shrink-0" aria-label="Day"><option :value="0">Day</option><option v-for="d in monthLength" :key="d" :value="d">{{ d }}</option></Select>
            <Select v-model="month" class="min-w-0 flex-1" aria-label="Month"><option :value="0">No date</option><option v-for="m in 12" :key="m" :value="m">{{ monthLabel(m) }}</option></Select>
            <Input v-if="month" v-model="year" inputmode="numeric" maxlength="4" class="w-20 shrink-0" placeholder="Year" aria-label="Year" />
          </div>
        </Field>
      </div>
      <Segmented v-if="month" v-model="repeat" size="sm" aria-label="How often" :options="[{ value: 'yearly', label: 'Every year' }, { value: 'once', label: 'Once' }, { value: 'past', label: 'It has been' }]" />
      <div class="flex gap-2">
        <Button type="submit" size="sm" :disabled="text.trim().length < 2"><Check /> Save</Button>
        <Button type="button" size="sm" variant="ghost" @click="editing = false"><X /> Cancel</Button>
      </div>
    </form>
    <div v-else class="flex items-center gap-2 sm:gap-3">
      <div class="min-w-0 flex-1">
        <p class="text-sm break-words">
          <template v-if="pieces">{{ pieces[0] }}<mark class="whitespace-nowrap rounded-md bg-primary/15 px-1 py-0.5 font-semibold text-primary">{{ pieces[1] }}</mark>{{ pieces[2] }}</template>
          <template v-else>{{ fact.text }}</template>
        </p>
        <p class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
          <span v-if="fact.date && !pieces" class="font-semibold text-primary">{{ dateWords(fact.date) }}</span>
          <span v-if="fact.next" class="inline-flex items-center gap-1 font-semibold text-foreground"><CalendarHeart class="size-3" />{{ nextWords(fact) }}</span>
          <span>{{ fact.kind === 'learned' ? 'Picked up in conversation' : 'You told it' }}, {{ new Date(fact.createdAt).toLocaleDateString() }}</span>
        </p>
        <ul v-if="steps" class="mt-1.5 flex flex-wrap items-center gap-1.5" aria-label="What it told you about this">
          <li v-for="s in steps" :key="s.key" :title="s.title" class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium" :class="look[s.state]">
            <component :is="icon[s.state]" class="size-3" aria-hidden="true" />{{ s.label }}<span class="sr-only">: {{ s.title }}</span>
          </li>
          <li v-if="unanswered"><button type="button" class="relative rounded-full px-2 py-0.5 text-[11px] font-bold text-primary after:absolute after:-inset-2 hover:underline" @click="gotIt">Got it</button></li>
        </ul>
      </div>
      <label v-if="fact.date?.day" class="flex shrink-0 flex-col items-center gap-1 text-[10px] font-medium text-muted-foreground">
        <Switch :model-value="fact.remind" :aria-label="`Remind me: ${fact.text}`" @update:model-value="(v: boolean) => put({ remind: v })" />
        Remind me
      </label>
      <div class="flex shrink-0 max-sm:flex-col">
        <Button size="icon-sm" variant="ghost" aria-label="Change this" @click="edit"><Pencil /></Button>
        <Button size="icon-sm" variant="ghost" aria-label="Forget this" @click="emit('remove')"><Trash2 /></Button>
      </div>
    </div>
  </li>
</template>
