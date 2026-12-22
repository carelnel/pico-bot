<script setup lang="ts">
import { AlarmClock, Bot, Music, Search, CalendarDays, ListChecks, LoaderCircle, MessageCircle, PartyPopper, Printer, Send, Sparkles, Sunrise, Target, Volume2 } from '@lucide/vue'
import type { VoiceCommand } from '~~/shared/commands'
import { commandGroups, voiceCommands } from '~~/shared/commands'
import { wakePresets } from '~~/shared/wake'
import type { Personality } from '~~/shared/personality'

interface Samples { personality: Personality; replies: Record<string, { lines: string[]; fromPico: boolean }> }

const { settings } = useSettings()
const personalities = ref<Personality[]>([])
const who = ref('')
const samples = ref<Samples | null>(null)

onMounted(async () => {
  personalities.value = (await api<Personality[]>('/api/personalities')) ?? []
})
watch(settings, (s) => s && !who.value && (who.value = s.ai.personality), { immediate: true })
watch(who, async (id) => {
  if (id) samples.value = (await api<Samples>(`/api/personalities/${id}`)) ?? null
})

const find = ref('')
const groups = computed(() => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean)
  const fits = (c: VoiceCommand) => {
    const text = `${c.title} ${c.does} ${c.examples.join(' ')} ${c.group}`.toLowerCase()
    return words.every((w) => text.includes(w))
  }
  return commandGroups.map((g) => [g, voiceCommands.filter((c) => c.group === g && fits(c))] as [string, VoiceCommand[]]).filter(([, list]) => list.length)
})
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
  tried.value = (await api<typeof tried.value>('/api/commands/try', { method: 'POST', body: { text: phrase.value, personality: who.value } })) ?? null
  trying.value = false
}
const printPage = () => window.print()
function example(text: string) {
  phrase.value = text
  tryIt()
}
</script>

<template>
  <div>
    <PageHeader eyebrow="Character" title="Things to say" :subtitle="`${voiceCommands.length} things your robot answers straight away, without asking the AI. They work even with the AI switched off, and each personality says them its own way. Anything else you say goes to the AI.`">
      <Button variant="outline" size="lg" class="rounded-xl print:hidden" @click="printPage"><Printer /> Print</Button>
    </PageHeader>

    <div class="mb-6 grid gap-4 lg:grid-cols-[1fr_auto] print:hidden">
      <Card class="gap-3 px-5">
        <form class="flex gap-2" @submit.prevent="tryIt">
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
        <Select v-model="who" class="min-w-48">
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
    <nav class="mb-6 flex flex-wrap gap-2 print:hidden" aria-label="Kinds of command">
      <a v-for="[group, commands] in groups" :key="group" :href="`#${group.replace(/\W+/g, '-')}`" class="inline-flex items-center gap-1.5 rounded-full border bg-background/40 px-3 py-1 text-sm font-semibold transition-colors hover:border-primary/60 hover:text-primary">
        <component :is="icons[group]" class="size-3.5" /> {{ group }} <span class="text-xs text-muted-foreground">{{ commands.length }}</span>
      </a>
    </nav>

    <div class="space-y-8">
      <section v-for="[group, commands] in groups" :id="group.replace(/\W+/g, '-')" :key="group" class="scroll-mt-6">
        <h2 class="mb-3 flex items-center gap-2 text-lg font-extrabold">
          <span class="flex size-8 items-center justify-center rounded-xl bg-primary/15 text-primary"><component :is="icons[group]" class="size-4" /></span>
          {{ group }}
        </h2>
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3 print:grid-cols-2">
          <Card v-for="c in commands" :key="c.key" class="gap-2 px-4 py-4 break-inside-avoid">
            <div class="flex items-start justify-between gap-2">
              <p class="font-extrabold">{{ c.title }}</p>
              <Badge v-if="c.needs" tone="warn" class="text-[10px]">{{ c.needs }}</Badge>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="e in c.examples"
                :key="e"
                type="button"
                class="rounded-full border bg-background/60 px-2.5 py-0.5 text-sm font-semibold transition hover:border-primary hover:text-primary"
                @click="example(e)"
              >
                “{{ e }}”
              </button>
            </div>
            <p class="text-sm text-muted-foreground">{{ c.does }}</p>
            <p v-if="sampleFor(c)" class="mt-auto rounded-xl bg-primary/8 px-3 py-2 text-sm italic">{{ samples?.personality.name }}: “{{ sampleFor(c) }}”</p>
          </Card>
        </div>
      </section>
    </div>

    <p class="mt-8 text-sm text-muted-foreground print:hidden">
      Want different words? Every line comes from the personality's file, under “Replies”. Change them on the <NuxtLink to="/personality" class="font-semibold text-primary">Personality</NuxtLink> page.
    </p>
  </div>
</template>
