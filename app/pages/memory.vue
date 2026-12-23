<script setup lang="ts">
import { BookOpen, Brain, Check, Ear, Pencil, Plus, Search, Trash2, X } from '@lucide/vue'
import type { Settings } from '~~/shared/settings'

interface Remembered { id: number; text: string; kind: 'told' | 'learned'; createdAt: string }
interface DiaryLine { id: number; day: string; text: string; createdAt: string }
interface MemoryData { memories: Remembered[]; diary: DiaryLine[]; limit: number }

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

// Things it knows.
const find = ref('')
const shown = computed(() => {
  const q = find.value.trim().toLowerCase()
  return (data.value?.memories ?? []).filter((m) => !q || m.text.toLowerCase().includes(q))
})
const fresh = ref('')
async function add() {
  if (fresh.value.trim().length < 2) return
  const r = await api('/api/memories', { method: 'POST', body: { text: fresh.value } })
  if (r) fresh.value = ''
  load()
}
const editing = ref<number | null>(null)
const draft = ref('')
function edit(m: Remembered) {
  editing.value = m.id
  draft.value = m.text
}
async function saveEdit() {
  if (editing.value === null) return
  await api(`/api/memories/${editing.value}`, { method: 'PUT', body: { text: draft.value } })
  editing.value = null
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
            <Input v-model="fresh" maxlength="300" placeholder="Tell it something: My sister Anna lives in Cape Town" />
            <Button type="submit" :disabled="fresh.trim().length < 2"><Plus /> Add</Button>
          </form>
          <p v-if="!data.memories.length" class="rounded-2xl bg-background/40 px-4 py-8 text-center text-sm text-muted-foreground">
            Nothing yet. Say "remember that I take my coffee black", or just mention things while you chat.
          </p>
          <p v-else-if="!shown.length" class="py-4 text-center text-sm text-muted-foreground">Nothing in its memory matches "{{ find }}".</p>
          <ul v-else class="max-h-[32rem] space-y-1.5 overflow-y-auto">
            <li v-for="m in shown" :key="m.id" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2">
              <template v-if="editing === m.id">
                <Input v-model="draft" maxlength="300" class="flex-1" @keydown.enter.prevent="saveEdit" @keydown.esc="editing = null" />
                <Button size="icon" aria-label="Save" @click="saveEdit"><Check /></Button>
                <Button size="icon" variant="ghost" aria-label="Cancel" @click="editing = null"><X /></Button>
              </template>
              <template v-else>
                <div class="min-w-0 flex-1">
                  <p class="break-words text-sm">{{ m.text }}</p>
                  <p class="text-[11px] text-muted-foreground">{{ m.kind === 'learned' ? 'Picked up in conversation' : 'You told it' }} · {{ new Date(m.createdAt).toLocaleDateString() }}</p>
                </div>
                <Button size="icon" variant="ghost" aria-label="Change this" @click="edit(m)"><Pencil /></Button>
                <Button size="icon" variant="ghost" aria-label="Forget this" @click="remove(m.id)"><Trash2 /></Button>
              </template>
            </li>
          </ul>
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
