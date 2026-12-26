<script setup lang="ts">
import { Check, FileText, LoaderCircle, Plus, RotateCcw, Save, ScrollText, Search, Sparkles, Trash2, Volume2 } from '@lucide/vue'
import { replyPlaceholders, replyTitles, situationReplies, voiceCommands } from '~~/shared/commands'
import type { Personality } from '~~/shared/personality'
import { HOUSE_RULES_ID } from '~~/shared/personality'

interface Listing extends Personality { edited: boolean }
interface Samples { personality: Personality; replies: Record<string, { lines: string[]; fromPico: boolean }> }

const { settings, robotId, load: reloadSettings, save } = useSettings({ hold: true })
const { robots } = useRobots()
const name = computed(() => robots.value?.find((r) => r.id === robotId.value)?.name ?? 'your robot')
/** The other robots that have a personality, for its card. */
const alsoOn = (id: string) => (robots.value ?? []).filter((r) => r.id !== robotId.value && settingsOf(r.id)?.ai.personality === id).map((r) => r.name)
const all = ref<Listing[]>([])
const list = computed(() => all.value.filter((p) => p.id !== HOUSE_RULES_ID))
const houseRules = computed(() => all.value.find((p) => p.id === HOUSE_RULES_ID))
const selectedId = ref<string>('')
const selected = computed(() => all.value.find((p) => p.id === selectedId.value))
const inUse = computed(() => settings.value?.ai.personality ?? 'pico')

async function load() {
  const r = await api<Listing[]>('/api/personalities?houseRules=1')
  if (r) all.value = r
  if (!selectedId.value) selectedId.value = inUse.value
}
onMounted(load)
watch(inUse, (v) => !selectedId.value && (selectedId.value = v))

// Sample lines, filled in, for the one being looked at; and the file, for the editor
const samples = ref<Samples | null>(null)
const draft = ref('')
const sampleLines = async (id: string) => (await api<Samples>(`/api/personalities/${id}`, { query: robotId.value ? { robot: robotId.value } : {} })) ?? null
watch(selectedId, async (id) => {
  samples.value = null
  draft.value = all.value.find((p) => p.id === id)?.source ?? ''
  if (id && id !== HOUSE_RULES_ID) samples.value = await sampleLines(id)
}, { immediate: true })

const tab = ref<'lines' | 'file'>('lines')
watch(selected, (p) => p && !draft.value && (draft.value = p.source))
const dirty = computed(() => selected.value && draft.value !== selected.value.source)
const saving = ref(false)

async function useIt(id: string) {
  await save('ai', { personality: id })
}
async function saveFile() {
  if (!selected.value) return
  saving.value = true
  const r = await api<Listing>(`/api/personalities/${selected.value.id}`, { method: 'PUT', body: { source: draft.value } })
  saving.value = false
  if (r) {
    useToast().good(`${r.name} saved. The next answer uses it.`)
    await load()
    samples.value = await sampleLines(r.id)
  }
  return Boolean(r)
}
async function resetOrDelete() {
  const p = selected.value
  if (!p) return
  const what = p.builtIn
    ? { title: `Put ${p.name} back the way it came?`, text: 'Your changes to this personality are thrown away.', yes: 'Put it back', danger: true }
    : { title: `Delete ${p.name}?`, text: 'Robots that have it go back to Pico.', yes: 'Delete', danger: true }
  if (!(await confirmIt(what))) return
  if (await api(`/api/personalities/${p.id}`, { method: 'DELETE' })) {
    if (!p.builtIn) await reloadSettings()
    if (!p.builtIn) selectedId.value = inUse.value === p.id ? 'pico' : inUse.value
    await load()
    draft.value = selected.value?.source ?? ''
    useToast().good(p.builtIn ? `${p.name} is back to the original.` : `${p.name} deleted.`)
  }
}

// New personality
const newOpen = ref(false)
const newName = ref('')
const newFrom = ref('')
async function create() {
  const r = await api<Listing>('/api/personalities', { method: 'POST', body: { name: newName.value, from: newFrom.value || undefined } })
  if (!r) return
  newOpen.value = false
  newName.value = ''
  await load()
  selectedId.value = r.id
  tab.value = 'file'
}

// Hear a line in the personality's voice
const playing = ref<string | null>(null)
let audio: HTMLAudioElement | null = null
async function hear(text: string, key: string) {
  const p = selected.value
  const s = settings.value
  if (!p || !s) return
  playing.value = key
  try {
    const blob = await $fetch<Blob>('/api/speech/say', {
      method: 'POST',
      body: { text, voice: p.voice || s.voice.ttsVoice, speaker: p.voice ? 0 : s.voice.speaker, speed: Math.min(2, Math.max(0.5, s.voice.speed * (p.speed ?? 1))) },
      responseType: 'blob',
    })
    audio?.pause()
    audio = new Audio(URL.createObjectURL(blob))
    await audio.play()
  } catch (error) {
    useToast().bad(errorText(error))
  }
  playing.value = null
}

const braces = (key: string) => `{${key}}`
// A personality has a line (or several) for every one of some two hundred moments: show a dozen,
// and let a search box or "Show all" bring up the rest.
const lineFind = ref('')
const allLines = ref(false)
watch(selectedId, () => {
  lineFind.value = ''
  allLines.value = false
})
const lineList = computed(() => {
  const words = lineFind.value.toLowerCase().split(/\s+/).filter(Boolean)
  return Object.entries(samples.value?.replies ?? {})
    .map(([key, r]) => ({ key, title: commandTitle(key), ...r }))
    .filter((r) => words.every((w) => `${r.title} ${r.key} ${r.lines.join(' ')}`.toLowerCase().includes(w)))
})
const linesShown = computed(() => (allLines.value || lineFind.value.trim() ? lineList.value : lineList.value.slice(0, 12)))
const commandTitle = (key: string) => replyTitles[key] ?? voiceCommands.find((c) => c.replies.includes(key))?.title ?? situationReplies.find((s) => s.key === key)?.title ?? key
</script>

<template>
  <div>
    <PageHeader eyebrow="Character" title="Personality" subtitle="Who your robot is: how it talks, its little habits, and what it says to the built-in voice commands. Each personality is a Markdown file you can read and change.">
      <Button size="lg" class="rounded-xl" @click="newOpen = true"><Plus /> New personality</Button>
    </PageHeader>

    <!-- Gallery -->
    <div class="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <button
        v-for="p in list"
        :key="p.id"
        type="button"
        class="group relative flex items-center gap-4 rounded-3xl border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg"
        :class="selectedId === p.id ? 'border-primary ring-2 ring-primary/30' : ''"
        @click="(selectedId = p.id), (tab = 'lines')"
      >
        <div class="size-20 shrink-0 overflow-hidden rounded-full shadow-inner" :style="{ boxShadow: `0 0 0 3px ${p.color}55` }">
          <RobotFace :expression="p.face" :eye-color="p.color" :look-around="selectedId === p.id" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-lg font-extrabold">{{ p.name }}</p>
            <Badge v-if="inUse === p.id" tone="brand"><Check class="size-3" /> {{ name }}</Badge>
            <Badge v-else-if="!p.builtIn" tone="good">Yours</Badge>
            <Badge v-else-if="p.edited" tone="warn">Edited</Badge>
          </div>
          <p class="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{{ p.tagline }}</p>
          <p v-if="alsoOn(p.id).length" class="mt-0.5 truncate text-xs font-semibold text-muted-foreground">{{ inUse === p.id ? 'Also' : 'Used by' }} {{ alsoOn(p.id).join(', ') }}</p>
        </div>
      </button>
    </div>

    <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <!-- The selected one -->
      <Card v-if="selected" class="gap-5 px-5 sm:px-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl text-white" :style="{ background: selected.color }">
              <ScrollText v-if="selected.id === HOUSE_RULES_ID" class="size-5" /><Sparkles v-else class="size-5" />
            </span>
            <div>
              <h2 class="text-xl font-extrabold">{{ selected.name }}</h2>
              <p class="text-sm text-muted-foreground">{{ selected.id }}.md<template v-if="selected.voice"> · suggests the voice {{ selected.voice }}</template></p>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button v-if="selected.id !== HOUSE_RULES_ID && inUse !== selected.id" class="rounded-xl" @click="useIt(selected.id)"><Check /> Use for {{ name }}</Button>
            <Segmented
              v-if="selected.id !== HOUSE_RULES_ID"
              v-model="tab"
              :options="[
                { value: 'lines', label: 'Lines' },
                { value: 'file', label: 'Edit file' },
              ]"
            />
          </div>
        </div>

        <template v-if="tab === 'lines' && selected.id !== HOUSE_RULES_ID">
          <p class="text-sm text-muted-foreground">What {{ selected.name }} says to each built-in command. When there are several, one is picked at random. Lines marked "from Pico" aren't in this file yet.</p>
          <div v-if="!samples" class="flex items-center gap-2 py-6 text-sm text-muted-foreground"><LoaderCircle class="size-4 animate-spin" /> Loading…</div>
          <div v-else class="relative">
            <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input v-model="lineFind" type="search" class="h-10 pl-9" :placeholder="`Find a line: “timer”, “good morning”, “joke”… (${Object.keys(samples.replies).length} moments)`" aria-label="Find a line" />
          </div>
          <p v-if="samples && !lineList.length" class="rounded-2xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">No line mentions “{{ lineFind }}”.</p>
          <div v-if="samples" class="grid gap-3 md:grid-cols-2">
            <div v-for="{ key, title, ...r } in linesShown" :key="key" class="rounded-2xl border bg-background/40 p-3">
              <div class="mb-1.5 flex items-center justify-between gap-2">
                <p class="text-xs font-bold tracking-wide text-muted-foreground uppercase">{{ title }}</p>
                <Badge v-if="r.fromPico" class="text-[10px]">from Pico</Badge>
              </div>
              <ul class="space-y-1">
                <li v-for="(l, i) in r.lines" :key="i" class="group flex items-start gap-2 text-sm">
                  <button type="button" class="relative mt-0.5 shrink-0 rounded-full p-0.5 text-muted-foreground opacity-60 after:absolute after:-inset-2 transition hover:bg-primary/15 hover:text-primary hover:opacity-100" :aria-label="`Hear: ${l}`" @click="hear(l, `${key}${i}`)">
                    <LoaderCircle v-if="playing === `${key}${i}`" class="size-3.5 animate-spin" /><Volume2 v-else class="size-3.5" />
                  </button>
                  <span>{{ l }}</span>
                </li>
              </ul>
            </div>
          </div>
          <div v-if="samples && linesShown.length < lineList.length" class="flex justify-center">
            <Button variant="outline" class="rounded-full" @click="allLines = true">Show all {{ lineList.length }} moments</Button>
          </div>
        </template>

        <template v-else>
          <p class="text-sm text-muted-foreground">
            <template v-if="selected.id === HOUSE_RULES_ID">These rules go to the AI with every personality. They're what keeps replies short, spoken and free of chatbot phrases.</template>
            <template v-else>Everything above <code class="rounded bg-muted px-1">## Replies</code> goes to the AI as its character. Under it, <code class="rounded bg-muted px-1">### key</code> headings hold the fixed lines for each voice command, one per <code class="rounded bg-muted px-1">-</code> line. Write <code class="rounded bg-muted px-1">*dance*</code> or <code class="rounded bg-muted px-1">*flap*</code> in a line to move the arms.</template>
          </p>
          <Textarea v-model="draft" rows="24" spellcheck="false" class="font-mono text-[13px] leading-relaxed" />
          <div class="flex flex-wrap items-center justify-between gap-2">
            <Button v-if="selected.edited || !selected.builtIn" variant="ghost" class="text-destructive" @click="resetOrDelete">
              <RotateCcw v-if="selected.builtIn" /><Trash2 v-else /> {{ selected.builtIn ? 'Reset to original' : 'Delete' }}
            </Button>
            <span v-else />
            <Button class="rounded-xl" :disabled="!dirty || saving" @click="saveFile"><LoaderCircle v-if="saving" class="animate-spin" /><Save v-else /> Save</Button>
            <SaveBar :changed="dirty" :save="saveFile" :undo="() => (draft = selected?.source ?? '')" :what="`${selected.name}'s file`" />
          </div>
        </template>
      </Card>

      <!-- Side notes -->
      <div class="space-y-6">
        <Card class="gap-3 px-5">
          <h2 class="font-extrabold" data-no-section>Sounding human</h2>
          <p class="text-sm text-muted-foreground">Every personality follows the house rules: short spoken sentences, contractions, opinions, no "Certainly!" or "I hope this helps", no "as an AI". The server also tidies each reply before it's spoken (dashes, symbols, markdown, chatbot sign-offs).</p>
          <Button variant="outline" class="rounded-xl" @click="(selectedId = HOUSE_RULES_ID), (tab = 'file')"><FileText /> Edit the house rules</Button>
          <p v-if="houseRules?.edited" class="text-xs text-muted-foreground">You've edited them. Reset puts back the originals.</p>
        </Card>
        <Card class="gap-3 px-5">
          <h2 class="font-extrabold" data-no-section>Placeholders for lines</h2>
          <dl class="space-y-1.5 text-sm">
            <div v-for="(what, key) in replyPlaceholders" :key="key" class="flex gap-2">
              <dt><code class="rounded bg-muted px-1 text-xs">{{ braces(String(key)) }}</code></dt>
              <dd class="text-muted-foreground">{{ what }}</dd>
            </div>
          </dl>
        </Card>
        <Card class="gap-2 px-5">
          <h2 class="font-extrabold" data-no-section>Each robot its own character</h2>
          <p class="text-sm text-muted-foreground">Which personality is used is up to each robot: pick the robot at the top, or just say "switch to Grumble" to it. The personalities themselves are shared, so an edited line changes for every robot that has it. See every command on the <NuxtLink to="/commands" class="font-semibold text-primary">voice commands</NuxtLink> page.</p>
        </Card>
      </div>
    </div>

    <Dialog v-model:open="newOpen">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New personality</DialogTitle>
          <DialogDescription>Start from a copy of one you like, or from a blank template with hints.</DialogDescription>
        </DialogHeader>
        <div class="space-y-4">
          <Field label="Name"><Input v-model="newName" maxlength="40" placeholder="e.g. Professor Bolt" @keydown.enter="newName.trim() && create()" /></Field>
          <Field label="Start from">
            <Select v-model="newFrom">
              <option value="">A blank template</option>
              <option v-for="p in list" :key="p.id" :value="p.id">A copy of {{ p.name }}</option>
            </Select>
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" @click="newOpen = false">Cancel</Button>
          <Button :disabled="!newName.trim()" @click="create"><Plus /> Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
