<script setup lang="ts">
import { BookOpen, Brain, CalendarHeart, Ear, Plus, Search, Trash2 } from '@lucide/vue'
import type { Topic } from '~~/shared/facts'
import { topics } from '~~/shared/facts'
import type { Settings } from '~~/shared/settings'
import type { Fact } from '~/lib/facts'

interface DiaryLine { id: number; day: string; text: string; createdAt: string }
interface MemoryData { memories: Fact[]; diary: DiaryLine[]; limit: number }

const { settings, save } = useSettings()
const data = ref<MemoryData | null>(null)
async function load() {
  data.value = (await api<MemoryData>('/api/memory')) ?? data.value
}
usePoll(load, 15_000)

// What it keeps, and how.
const chat = computed(() => settings.value?.chat)
async function set(patch: Partial<Settings['chat']>) {
  await save('chat', patch, true)
  load()
}

// The dates it brings up by itself.
const day = computed(() => settings.value?.day)
const stages = computed(() => ({ week: day.value?.dateWeekBefore ?? true, before: day.value?.dateDayBefore ?? true, day: day.value?.dateOnDay ?? true }))
const setDay = (patch: Partial<Settings['day']>) => save('day', patch, true)

// Things it knows, by category. "Coming up" is every date still to come, nearest first.
const route = useRoute()
const lit = computed(() => Number(route.query.fact) || null)
const find = ref('')
const show = ref<'all' | 'soon' | Topic>(route.query.show === 'soon' ? 'soon' : 'all')
const found = computed(() => {
  const q = find.value.trim().toLowerCase()
  return (data.value?.memories ?? []).filter((m) => !q || m.text.toLowerCase().includes(q))
})
const chips = computed(() => {
  const all = data.value?.memories ?? []
  return [
    { value: 'all' as const, label: 'All', n: all.length },
    { value: 'soon' as const, label: 'Coming up', n: all.filter((m) => m.next).length },
    ...topics.map((t) => ({ value: t.key, label: t.label, n: all.filter((m) => m.topic === t.key).length })),
  ].filter((c) => c.n || c.value === 'all' || c.value === show.value)
})
const nearest = (a: Fact, b: Fact) => (a.next?.days ?? 9999) - (b.next?.days ?? 9999)
const groups = computed(() => {
  if (show.value === 'soon') return [{ key: 'soon', label: 'Coming up', facts: found.value.filter((m) => m.next).sort(nearest) }].filter((g) => g.facts.length)
  return topics.filter((t) => show.value === 'all' || show.value === t.key)
    .map((t) => ({ key: t.key as string, label: t.label as string, facts: found.value.filter((m) => m.topic === t.key).sort(nearest) }))
    .filter((g) => g.facts.length)
})
const fresh = ref('')
async function add() {
  if (fresh.value.trim().length < 2) return
  const r = await api('/api/memories', { method: 'POST', body: { text: fresh.value } })
  if (r) fresh.value = ''
  load()
}
async function remove(id: number) {
  await api(`/api/memories/${id}`, { method: 'DELETE' })
  load()
}
async function removeDiary(id: number) {
  await api(`/api/diary/${id}`, { method: 'DELETE' })
  load()
}

// Wiping asks first: there is no undo.
const wipe = ref<'all' | 'learned' | 'diary' | null>(null)
const wipeWords = { all: 'Forget everything: every fact and the whole diary', learned: 'Forget what it picked up by itself', diary: 'Empty the diary' }
async function doWipe() {
  if (!wipe.value) return
  await api(`/api/memory?what=${wipe.value}`, { method: 'DELETE' })
  wipe.value = null
  useToast().good('Forgotten.')
  load()
}

const dayWords = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const diaryDays = computed(() => {
  const out: { day: string; lines: DiaryLine[] }[] = []
  for (const line of data.value?.diary ?? []) {
    const last = out.at(-1)
    if (last?.day === line.day) last.lines.push(line)
    else out.push({ day: line.day, lines: [line] })
  }
  return out
})
</script>

<template>
  <div>
    <PageHeader eyebrow="Character" title="Memory" subtitle="Everything the robot keeps about you from one day to the next. Nothing here is hidden: change a line, delete it, or wipe the lot." />

    <div v-if="chat && data" class="grid gap-6 xl:grid-cols-[1fr_minmax(0,420px)]">
      <div class="min-w-0 space-y-6">
        <Card class="gap-4 px-6">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="flex items-center gap-2 text-lg font-extrabold"><Brain class="size-5 text-primary" /> Things it knows <span class="text-sm font-semibold text-muted-foreground">{{ data.memories.length }} of {{ data.limit }}</span></h2>
            <div class="relative">
              <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input v-model="find" placeholder="Search" class="w-44 pl-9" aria-label="Search its memory" />
            </div>
          </div>
          <form class="flex gap-2" @submit.prevent="add">
            <Input v-model="fresh" maxlength="300" placeholder="Tell it something: Anna's birthday is on the 3rd of March" />
            <Button type="submit" :disabled="fresh.trim().length < 2"><Plus /> Add</Button>
          </form>
          <p v-if="!data.memories.length" class="rounded-2xl bg-background/40 px-4 py-8 text-center text-sm text-muted-foreground">
            Nothing yet. Say "remember that I take my coffee black", or just mention things while you chat.
          </p>
          <template v-else>
            <div class="flex flex-wrap gap-1.5" role="group" aria-label="Category">
              <button
                v-for="c in chips" :key="c.value" type="button" :aria-pressed="show === c.value"
                class="rounded-full border px-3 py-2 text-xs font-medium transition-colors sm:py-1"
                :class="show === c.value ? 'border-primary bg-primary/15 text-primary' : 'bg-background/40 text-muted-foreground hover:border-primary/50 hover:text-foreground'"
                @click="show = c.value">{{ c.label }} <span class="tabular-nums opacity-70">{{ c.n }}</span></button>
            </div>
            <p v-if="!groups.length" class="py-4 text-center text-sm text-muted-foreground">{{ find ? `Nothing here matches "${find}".` : 'Nothing here.' }}</p>
            <div v-else class="max-h-[40rem] space-y-4 overflow-y-auto p-0.5">
              <section v-for="g in groups" :key="g.key">
                <h3 class="mb-1.5 text-xs font-bold tracking-wide text-muted-foreground uppercase">{{ g.label }}</h3>
                <ul class="space-y-1.5">
                  <FactRow v-for="m in g.facts" :key="m.id" :fact="m" :stages="stages" :lit="m.id === lit" @changed="load" @remove="remove(m.id)" />
                </ul>
              </section>
            </div>
          </template>
        </Card>

        <Card class="gap-4 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><BookOpen class="size-5 text-primary" /> Diary</h2>
          <p class="text-sm text-muted-foreground">After a chat has gone quiet, the AI writes a line or two about it, so yesterday's conversation isn't gone today. Lines are dropped after {{ chat.diaryDays }} days.</p>
          <p v-if="!chat.diary" class="rounded-2xl bg-background/40 px-4 py-6 text-center text-sm text-muted-foreground">The diary is switched off.</p>
          <p v-else-if="!diaryDays.length" class="rounded-2xl bg-background/40 px-4 py-6 text-center text-sm text-muted-foreground">No entries yet. The first one appears a few minutes after a proper chat.</p>
          <div v-else class="max-h-[28rem] space-y-4 overflow-y-auto">
            <div v-for="d in diaryDays" :key="d.day">
              <p class="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">{{ dayWords(d.day) }}</p>
              <ul class="space-y-1.5">
                <li v-for="line in d.lines" :key="line.id" class="flex items-start gap-3 rounded-xl border bg-background/40 px-3 py-2">
                  <p class="min-w-0 flex-1 break-words text-sm">{{ line.text }}</p>
                  <Button size="icon" variant="ghost" aria-label="Delete this entry" @click="removeDiary(line.id)"><Trash2 /></Button>
                </li>
              </ul>
            </div>
          </div>
        </Card>
      </div>

      <div class="space-y-6 xl:sticky xl:top-8 xl:self-start">
        <Card class="gap-5 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Ear class="size-5 text-primary" /> What it keeps</h2>
          <Field label="Learns about you" hint="Only what you ask it to remember, or also what you mention in passing (names, likes, plans).">
            <Segmented :model-value="chat.learn" :options="[{ value: 'asked', label: 'Only when asked' }, { value: 'auto', label: 'As we chat' }]" @update:model-value="(v) => set({ learn: v as 'asked' | 'auto' })" />
          </Field>
          <Field label="Keeps a diary" hint="A short note after each proper chat. Uses the AI, so it costs a little." inline>
            <Switch :model-value="chat.diary" @update:model-value="(v: boolean) => set({ diary: v })" />
          </Field>
          <Field v-if="chat.diary" :label="`Diary entries are kept ${chat.diaryDays} days`">
            <input :value="chat.diaryDays" type="range" min="7" max="365" step="1" class="w-full" @change="(e) => set({ diaryDays: Number((e.target as HTMLInputElement).value) })" />
          </Field>
          <p class="text-xs text-muted-foreground">All of this lives in the database on your own server. The AI is shown the facts that fit what you just said, and the last few diary entries.</p>
        </Card>

        <Card v-if="day" class="gap-5 px-6">
          <div class="space-y-1">
            <h2 class="flex items-center gap-2 text-lg font-extrabold"><CalendarHeart class="size-5 text-primary" /> Dates it brings up</h2>
            <p class="text-sm text-muted-foreground">Birthdays, anniversaries and coming events are switched on by themselves; the switch beside a fact turns one off. One robot says it, once, and ticks it off when you answer. If nobody was there, it tries once more.</p>
          </div>
          <Field label="A week before" inline><Switch :model-value="day.dateWeekBefore" @update:model-value="(v: boolean) => setDay({ dateWeekBefore: v })" /></Field>
          <Field label="The day before" inline><Switch :model-value="day.dateDayBefore" @update:model-value="(v: boolean) => setDay({ dateDayBefore: v })" /></Field>
          <Field label="On the day" inline><Switch :model-value="day.dateOnDay" @update:model-value="(v: boolean) => setDay({ dateOnDay: v })" /></Field>
        </Card>

        <Card class="gap-3 px-6">
          <h2 class="text-lg font-extrabold">Forget</h2>
          <p class="text-sm text-muted-foreground">You can also say "forget that" or "forget everything" to the robot.</p>
          <template v-if="!wipe">
            <Button variant="outline" :disabled="!data.memories.some((m) => m.kind === 'learned')" @click="wipe = 'learned'">What it picked up by itself</Button>
            <Button variant="outline" :disabled="!data.diary.length" @click="wipe = 'diary'">The diary</Button>
            <Button variant="outline" class="text-destructive" :disabled="!data.memories.length && !data.diary.length" @click="wipe = 'all'">Everything</Button>
          </template>
          <div v-else class="space-y-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4">
            <p class="text-sm font-semibold">{{ wipeWords[wipe] }}? This can't be undone.</p>
            <div class="flex gap-2">
              <Button variant="destructive" @click="doWipe">Yes, forget</Button>
              <Button variant="ghost" @click="wipe = null">Keep it</Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  </div>
</template>
