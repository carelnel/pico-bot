<script setup lang="ts">
import { AlarmClock, Bot, ChevronDown, Link2, Music, Plus, Trash2, Wand2, Search, CalendarDays, ListChecks, LoaderCircle, MessageCircle, PartyPopper, Printer, Send, Sparkles, Sunrise, Target, Volume2 } from '@lucide/vue'
import type { VoiceCommand } from '~~/shared/commands'
import { commandGroups, voiceCommands } from '~~/shared/commands'
import { wakePresets } from '~~/shared/wake'
import { allChestAnimations } from '~~/shared/chest'
import { expressions, gestures } from '~~/shared/face'
import type { OwnCommand } from '~~/shared/settings'
import type { Personality } from '~~/shared/personality'

interface Samples { personality: Personality; replies: Record<string, { lines: string[]; fromPico: boolean }> }

const { settings, robotId, save } = useSettings()

// Commands of your own
const own = ref<OwnCommand[]>([])
const ownSaved = ref('[]')
watch(settings, (s) => {
  if (!s || ownSaved.value !== '[]') return
  own.value = JSON.parse(JSON.stringify(s.own.commands))
  ownSaved.value = JSON.stringify(own.value)
}, { immediate: true })
const ownChanged = computed(() => JSON.stringify(own.value) !== ownSaved.value)
const phrasesOf = (c: OwnCommand) => c.phrases.join(', ')
function setPhrases(c: OwnCommand, text: string) {
  c.phrases = text.split(/[,\n]/).map((p) => p.trim()).filter(Boolean).slice(0, 6)
}
function addOwn() {
  own.value.push({ id: Math.random().toString(36).slice(2, 10), phrases: [], reply: '', expression: 'happy', chest: 'check', gesture: 'none', url: '', method: 'GET', body: '', failed: '' })
}
async function saveOwn() {
  const ready = own.value.filter((c) => c.phrases.length)
  if (ready.some((c) => c.phrases.some((p) => p.length < 3))) {
    useToast().show('A phrase needs at least three letters.')
    return false
  }
  if (!(await save('own', { commands: ready }))) return false
  own.value = ready
  ownSaved.value = JSON.stringify(ready)
  return true
}
const drawings = computed(() => allChestAnimations(settings.value?.chest.custom ?? []).filter((a) => a.key !== 'startup'))
const personalities = ref<Personality[]>([])
const who = ref('')
const samples = ref<Samples | null>(null)

onMounted(async () => {
  personalities.value = (await api<Personality[]>('/api/personalities')) ?? []
})
// In the words of the robot picked in the menu, until another personality is chosen here.
watch(() => settings.value?.ai.personality, (p) => p && (who.value = p), { immediate: true })
watch(who, async (id) => {
  if (id) samples.value = (await api<Samples>(`/api/personalities/${id}`)) ?? null
})

// The portal's search links here with the command it found: /commands?q=The time
const route = useRoute()
const find = ref(typeof route.query.q === 'string' ? route.query.q : '')
watch(() => route.query.q, (q) => typeof q === 'string' && (find.value = q))
const groups = computed(() => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean)
  const fits = (c: VoiceCommand) => {
    const text = `${c.title} ${c.does} ${c.examples.join(' ')} ${c.group}`.toLowerCase()
    return words.every((w) => text.includes(w))
  }
  return commandGroups.map((g) => [g, voiceCommands.filter((c) => c.group === g && fits(c))] as [string, VoiceCommand[]]).filter(([, list]) => list.length)
})
// One kind of thing to say at a time: all of them together are some thirty screens on a phone.
const tabs = computed(() => [...commandGroups.map((g) => ({ key: g as string, label: g as string, count: voiceCommands.filter((c) => c.group === g).length })), { key: 'own', label: 'Your own', count: own.value.length }])
const tab = usePageTabs(tabs)
const icons: Record<string, unknown> = { Everyday: CalendarDays, 'Reminders & timers': AlarmClock, 'Your day': Sunrise, 'Lists & notes': ListChecks, 'Sound & light': Volume2, Music: Music, Focus: Target, 'The robot': Bot, Fun: PartyPopper, Chat: MessageCircle }
const sampleFor = (c: VoiceCommand) => samples.value?.replies[c.replies[0]!]?.lines[0]

const wakeWord = computed(() => {
  const w = settings.value?.wake
  if (!w?.enabled) return null
  if (w.engine === 'whisper') return w.phrase
  return w.model.startsWith('custom:') ? w.model.slice(7).replace(/\.onnx$/, '').replace(/_/g, ' ') : (wakePresets.find((p) => p.key === w.model)?.label ?? w.model)
})

// Try a phrase
const phrase = ref('')
const trying = ref(false)
const tried = ref<{ command: string | null; title?: string; say: string | null; note?: string; heard: string } | null>(null)
async function tryIt() {
  if (!phrase.value.trim()) return
  trying.value = true
  tried.value = (await api<typeof tried.value>('/api/commands/try', { method: 'POST', body: { text: phrase.value, personality: who.value, ...(robotId.value ? { robot: robotId.value } : {}) } })) ?? null
  trying.value = false
}
const printPage = () => window.print()
// On a phone a card opens with a tap; a search opens what it found.
const opened = ref(new Set<string>())
const isOpen = (key: string) => opened.value.has(key) || Boolean(find.value.trim())
function toggle(key: string) {
  const next = new Set(opened.value)
  if (!next.delete(key)) next.add(key)
  opened.value = next
}
// The answer appears in the box at the top. Tapped from far down the page, that box is out of
// sight, so the answer is also shown where you are.
const tryBox = ref<HTMLElement>()
async function example(text: string) {
  phrase.value = text
  await tryIt()
  const box = tryBox.value?.getBoundingClientRect()
  if (tried.value && box && (box.bottom < 60 || box.top > window.innerHeight)) useToast().show(tried.value.command ? `“${tried.value.say}”` : tried.value.note ?? '', 'info', 6000)
}
</script>

<template>
  <div>
    <PageHeader eyebrow="Character" title="Things to say" :subtitle="`${voiceCommands.length} things your robot answers straight away, without asking the AI. They work even with the AI switched off, and each personality says them its own way. Anything else you say goes to the AI.`" plain>
      <Button variant="outline" size="lg" class="rounded-xl print:hidden" @click="printPage"><Printer /> Print</Button>
    </PageHeader>

    <div class="mb-6 grid gap-4 lg:grid-cols-[1fr_auto] print:hidden">
      <Card class="gap-3 px-5">
        <form ref="tryBox" class="flex gap-2" @submit.prevent="tryIt">
          <Input v-model="phrase" placeholder="Try a phrase, like &quot;set a timer for ten minutes&quot;" />
          <Button type="submit" :disabled="trying || !phrase.trim()" aria-label="Try"><LoaderCircle v-if="trying" class="animate-spin" /><Send v-else /></Button>
        </form>
        <div v-if="tried" class="rounded-2xl bg-muted/60 px-4 py-3 text-sm">
          <template v-if="tried.command">
            <p class="font-bold"><Sparkles class="mr-1 inline size-4 text-primary" />{{ tried.title }}</p>
            <p class="mt-1">“{{ tried.say }}”</p>
          </template>
          <p v-else class="text-muted-foreground">{{ tried.note }}</p>
        </div>
      </Card>
      <Card class="justify-center gap-2 px-5">
        <p class="text-xs font-bold tracking-wide text-muted-foreground uppercase">Answering as</p>
        <Select v-model="who" class="min-w-48" aria-label="Whose answers to show">
          <option v-for="p in personalities" :key="p.id" :value="p.id">{{ p.name }}</option>
        </Select>
      </Card>
    </div>

    <Card class="mb-6 flex-row flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
      <p class="font-bold">How to ask</p>
      <p class="text-sm text-muted-foreground">
        <template v-if="wakeWord">Say <strong class="text-foreground">“{{ wakeWord }}”</strong>, wait for the eyes to look up (or just keep talking), then say the command.</template>
        <template v-else>Press the talk button (or hold the face), then say the command. Or switch on a <NuxtLink to="/wake" class="font-semibold text-primary">wake word</NuxtLink>.</template>
        You can add “please”, or the robot's name, anywhere you like.
      </p>
    </Card>

    <div class="relative mb-3 max-w-md print:hidden">
      <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input v-model="find" type="search" class="pl-9" placeholder="Find something to say: timer, list, weather…" aria-label="Find a command" />
    </div>
    <p v-if="find && !groups.length" class="mb-6 rounded-2xl border border-dashed px-5 py-6 text-sm text-muted-foreground print:hidden">
      Nothing built in matches “{{ find }}”. You can still just say it: anything that isn't on this page goes to the AI.
    </p>

    <PageTabs v-if="!find.trim()" v-model="tab" :tabs="tabs" />

    <!-- One kind at a time; all of them for a search, and on paper. -->
    <div class="space-y-8">
      <section v-for="[group, commands] in groups" :id="group.replace(/\W+/g, '-')" :key="group" :data-tab="group" class="scroll-mt-28" :class="!find.trim() && tab !== group && 'hidden print:block'">
        <h2 class="mb-3 flex items-center gap-2 text-lg font-extrabold">
          <span class="flex size-8 items-center justify-center rounded-xl bg-primary/15 text-primary"><component :is="icons[group]" class="size-4" /></span>
          {{ group }}
        </h2>
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3 print:grid-cols-2">
          <Card v-for="c in commands" :key="c.key" class="gap-2 px-4 py-4 break-inside-avoid">
            <div class="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
              <p class="font-extrabold">{{ c.title }}</p>
              <Badge v-if="c.needs" tone="warn" class="text-[11px] whitespace-normal">{{ c.needs }}</Badge>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="e in c.examples"
                :key="e"
                type="button"
                class="rounded-full border bg-background/60 px-2.5 py-1 text-left text-sm font-semibold transition hover:border-primary hover:text-primary md:py-0.5"
                @click="example(e)"
              >
                “{{ e }}”
              </button>
            </div>
            <!-- A phone shows the name and what to say; what it does and its answer open with a tap, so 124 cards stay a list you can thumb through. -->
            <button type="button" class="-my-1 flex items-center gap-1 self-start py-1 text-xs font-bold text-primary md:hidden print:hidden" :aria-expanded="isOpen(c.key)" @click="toggle(c.key)">
              <ChevronDown class="size-4 transition-transform" :class="isOpen(c.key) && 'rotate-180'" /> {{ isOpen(c.key) ? 'Less' : 'What it does, and its answer' }}
            </button>
            <p class="text-sm text-muted-foreground print:block" :class="!isOpen(c.key) && 'max-md:hidden'">{{ c.does }}</p>
            <p v-if="sampleFor(c)" class="mt-auto rounded-xl bg-primary/8 px-3 py-2 text-sm italic print:block" :class="!isOpen(c.key) && 'max-md:hidden'">{{ samples?.personality.name }}: “{{ sampleFor(c) }}”</p>
          </Card>
        </div>
      </section>
    </div>

    <section v-show="tab === 'own' && !find.trim()" id="your-own" data-tab="own" class="scroll-mt-28 print:hidden">
      <h2 class="mb-1 flex items-center gap-2 text-lg font-extrabold">
        <span class="flex size-8 items-center justify-center rounded-xl bg-primary/15 text-primary"><Wand2 class="size-4" /></span>
        Your own
      </h2>
      <p class="mb-3 max-w-3xl text-sm text-muted-foreground">
        Teach it a phrase: what it answers, the face and chest drawing that go with it, and, if you like, a web address it calls when you say it
        (a smart-home hook, a script on another machine). Yours win over the built-in ones, so you can replace any of those too.
      </p>
      <div class="grid gap-3 lg:grid-cols-2">
        <Card v-for="(c, i) in own" :key="c.id" class="gap-3 px-4 py-4">
          <div class="flex items-start gap-2">
            <Field label="When you say" hint="One phrase, or a few with commas between them." class="flex-1" :for="`own-p-${c.id}`">
              <Input :id="`own-p-${c.id}`" :model-value="phrasesOf(c)" placeholder="movie time, start the movie" @change="setPhrases(c, ($event.target as HTMLInputElement).value)" />
            </Field>
            <Button variant="ghost" size="icon" class="mt-6" aria-label="Remove this command" @click="own.splice(i, 1)"><Trash2 /></Button>
          </div>
          <Field label="It answers" :for="`own-r-${c.id}`">
            <Input :id="`own-r-${c.id}`" v-model="c.reply" maxlength="300" placeholder="Lights down. Enjoy the film!" />
          </Field>
          <div class="grid grid-cols-3 gap-2">
            <Field label="Face" :for="`own-e-${c.id}`">
              <Select :id="`own-e-${c.id}`" v-model="c.expression"><option v-for="e in expressions" :key="e.key" :value="e.key">{{ e.label }}</option></Select>
            </Field>
            <Field label="Chest" :for="`own-c-${c.id}`">
              <Select :id="`own-c-${c.id}`" v-model="c.chest"><option v-for="a in drawings" :key="a.key" :value="a.key">{{ a.label }}</option></Select>
            </Field>
            <Field label="Arms" :for="`own-g-${c.id}`">
              <Select :id="`own-g-${c.id}`" v-model="c.gesture"><option v-for="g in gestures" :key="g.key" :value="g.key">{{ g.key === 'none' ? 'Still' : g.label }}</option></Select>
            </Field>
          </div>
          <details class="rounded-xl border px-3 py-2 text-sm" :open="!!c.url">
            <summary class="cursor-pointer font-semibold"><Link2 class="mr-1 inline size-4" /> Also call a web address</summary>
            <div class="mt-3 space-y-3">
              <div class="flex gap-2">
                <Select v-model="c.method" class="w-24" aria-label="How to call it"><option value="GET">GET</option><option value="POST">POST</option></Select>
                <Input v-model="c.url" placeholder="http://homeassistant.local:8123/api/webhook/movie-time" aria-label="Web address" />
              </div>
              <Field v-if="c.method === 'POST'" label="What to send" hint="Plain text or JSON. Leave empty to send nothing." :for="`own-b-${c.id}`">
                <Textarea :id="`own-b-${c.id}`" v-model="c.body" rows="2" placeholder="{&quot;scene&quot;: &quot;movie&quot;}" />
              </Field>
              <Field label="If that fails, it says" :for="`own-f-${c.id}`">
                <Input :id="`own-f-${c.id}`" v-model="c.failed" placeholder="That didn't work. I couldn't reach it." />
              </Field>
              <p class="text-xs text-muted-foreground">
                The server calls it, not the robot, and waits up to six seconds. Put <code>{result}</code> in the answer to have it read out what came back
                (the first line of text, or the <code>message</code>, <code>text</code>, <code>state</code> or <code>value</code> of a JSON answer).
              </p>
            </div>
          </details>
        </Card>
        <button type="button" class="flex min-h-32 items-center justify-center gap-2 rounded-3xl border border-dashed text-sm font-bold text-muted-foreground transition hover:border-primary hover:text-primary" @click="addOwn">
          <Plus class="size-4" /> Add a command of your own
        </button>
      </div>
      <p v-if="ownChanged" class="mt-3 text-sm text-muted-foreground">Save, then try one in the box at the top of this page.</p>
    </section>
    <SaveBar :changed="ownChanged" :save="saveOwn" :undo="() => (own = JSON.parse(ownSaved))" what="your commands" />

    <p class="mt-8 text-sm text-muted-foreground print:hidden">
      Want different words? Every line comes from the personality's file, under “Replies”. Change them on the <NuxtLink to="/personality" class="font-semibold text-primary">Personality</NuxtLink> page.
    </p>
  </div>
</template>
