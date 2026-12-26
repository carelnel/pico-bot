<script setup lang="ts">
// What is in the morning briefing and in which order: one list for the whole week, or one for
// weekdays and one for weekends. And the sites its headlines come from.
import { ArrowDown, ArrowUp, LoaderCircle, Plus, X } from '@lucide/vue'
import type { BriefingPart, Settings } from '~~/shared/settings'
import { briefingKinds } from '~~/shared/settings'

type Plans = Pick<Settings['day'], 'briefingWeekdays' | 'briefingWeekends' | 'briefingSameAllWeek' | 'newsFeeds' | 'newsCount'>
const plans = defineModel<Plans>({ required: true })

const which = ref<'briefingWeekdays' | 'briefingWeekends'>('briefingWeekdays')
const key = computed(() => (plans.value.briefingSameAllWeek ? 'briefingWeekdays' : which.value))
const parts = computed(() => plans.value[key.value])
const kind = (k: BriefingPart['key']) => briefingKinds.find((x) => x.key === k)!
const change = (list: BriefingPart[]) => (plans.value[key.value] = list)
const turn = (i: number, on: boolean) => change(parts.value.map((p, n) => (n === i ? { ...p, on } : p)))
function move(i: number, by: -1 | 1) {
  const list = [...parts.value]
  list.splice(i + by, 0, ...list.splice(i, 1))
  change(list)
}
function split(own: boolean) {
  // The weekend starts out as what the week has.
  if (own) plans.value.briefingWeekends = plans.value.briefingWeekdays.map((p) => ({ ...p }))
  plans.value.briefingSameAllWeek = !own
  which.value = own ? 'briefingWeekends' : 'briefingWeekdays'
}

const newsOn = computed(() => [plans.value.briefingWeekdays, ...(plans.value.briefingSameAllWeek ? [] : [plans.value.briefingWeekends])].some((l) => l.some((p) => p.key === 'news' && p.on)))
const address = ref('')
const finding = ref(false)
const sample = ref<{ name: string; titles: string[] } | null>(null)
async function add() {
  if (!address.value.trim() || finding.value) return
  finding.value = true
  const r = await api<{ feed: { name: string; url: string }; titles: string[] }>('/api/news/find', { method: 'POST', body: { address: address.value.trim() } })
  finding.value = false
  if (!r) return
  address.value = ''
  sample.value = { name: r.feed.name, titles: r.titles }
  if (!plans.value.newsFeeds.some((f) => f.url === r.feed.url)) plans.value.newsFeeds = [...plans.value.newsFeeds, r.feed].slice(0, 8)
}
const site = (url: string) => new URL(url).hostname.replace(/^(www|feeds|rss)\./, '')
</script>

<template>
  <div class="space-y-4">
    <Field label="Something else at weekends" inline><Switch :model-value="!plans.briefingSameAllWeek" @update:model-value="split" /></Field>
    <Segmented v-if="!plans.briefingSameAllWeek" v-model="which" size="sm" aria-label="Which days" :options="[{ value: 'briefingWeekdays', label: 'Monday to Friday' }, { value: 'briefingWeekends', label: 'Weekends' }]" />
    <ol class="space-y-1.5" aria-label="What is in the briefing, in order">
      <li v-for="(p, i) in parts" :key="p.key" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2">
        <Switch :model-value="p.on" :aria-label="`${kind(p.key).label} in the briefing`" @update:model-value="(v: boolean) => turn(i, v)" />
        <div class="min-w-0 flex-1" :class="!p.on && 'opacity-60'">
          <p class="truncate text-sm font-semibold">{{ kind(p.key).label }}</p>
          <p class="truncate text-xs text-muted-foreground">{{ kind(p.key).blurb }}</p>
        </div>
        <Button size="icon-sm" variant="ghost" :disabled="i === 0" :aria-label="`${kind(p.key).label}: earlier`" @click="move(i, -1)"><ArrowUp /></Button>
        <Button size="icon-sm" variant="ghost" :disabled="i === parts.length - 1" :aria-label="`${kind(p.key).label}: later`" @click="move(i, 1)"><ArrowDown /></Button>
      </li>
    </ol>

    <div class="space-y-3 rounded-2xl bg-muted/50 p-4">
      <div>
        <h3 class="text-sm font-bold">Headlines from</h3>
        <p class="text-xs text-muted-foreground">Type the address of a news site or a blog. Ask “what's in the news?” at any time{{ newsOn ? '' : ', or switch Headlines on above' }}.</p>
      </div>
      <ul v-if="plans.newsFeeds.length" class="flex flex-wrap gap-2">
        <li v-for="f in plans.newsFeeds" :key="f.url" class="inline-flex max-w-full items-center gap-1 rounded-full border bg-card-solid py-1 pr-1 pl-3 text-xs font-medium" :title="f.url">
          <span class="truncate">{{ f.name }}</span><span class="shrink-0 text-muted-foreground max-sm:hidden">{{ site(f.url) }}</span>
          <button type="button" class="relative rounded-full p-1 text-muted-foreground after:absolute after:-inset-2 hover:text-foreground" :aria-label="`Take ${f.name} off`" @click="plans.newsFeeds = plans.newsFeeds.filter((x) => x.url !== f.url)"><X class="size-3" /></button>
        </li>
      </ul>
      <form v-if="plans.newsFeeds.length < 8" class="flex gap-2" @submit.prevent="add">
        <Input v-model="address" placeholder="example.com" aria-label="Address of a news site" autocapitalize="off" spellcheck="false" class="flex-1" />
        <Button type="submit" variant="outline" :disabled="finding || !address.trim()"><LoaderCircle v-if="finding" class="animate-spin" /><Plus v-else /> Add</Button>
      </form>
      <div v-if="sample" class="text-xs" aria-live="polite">
        <p class="font-semibold">Found {{ sample.name }}. Its newest:</p>
        <ul class="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground"><li v-for="t in sample.titles" :key="t">{{ t }}</li></ul>
      </div>
      <Field v-if="plans.newsFeeds.length" :label="plans.newsCount === 1 ? 'One headline' : `${plans.newsCount} headlines`"><input v-model.number="plans.newsCount" type="range" min="1" max="8" step="1" class="w-full" /></Field>
    </div>
  </div>
</template>
