<script setup lang="ts">
import { releases } from '~~/shared/whatsnew'
import { boardName } from '~~/shared/boards'
import { Activity, AlarmClock, Circle, CircleCheck, Bell, BellRing, CalendarDays, Clock, CloudSun, Cpu, Hand, Heart, ListChecks, MessageCircle, Mic, PartyPopper, Plus, Smile, Target, Timer, Volume2, VolumeX, Wifi } from '@lucide/vue'
import type { Command, RobotSummary } from '~~/shared/protocol'
import { ago } from '~/lib/time'
import { faceLook, soundModes } from '~~/shared/settings'
import { clockPalette } from '~~/shared/clock'
import { weatherEmoji } from '~~/shared/weather'

const { settings } = useSettings()
const robots = ref<RobotSummary[] | null>(null)
usePoll(async () => {
  const r = await $fetch<RobotSummary[]>('/api/robots').catch(() => null)
  if (r) robots.value = r
}, 3000)

// What is going on today, for the strip under the hero.
const { today, refresh } = useToday()
usePoll(refresh, 5000)
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: today.value?.timeZone }).toLowerCase()
async function setSound(body: Record<string, unknown>) {
  if (await api('/api/sound', { method: 'POST', body })) await Promise.all([refresh(), useSettings().load()])
}
const nextTimer = computed(() => today.value?.reminders.find((r) => r.kind === 'timer'))
const nextReminder = computed(() => today.value?.reminders.find((r) => r.kind !== 'timer'))
const nextEvent = computed(() => today.value?.events.find((e) => !e.allDay && Date.parse(e.start) > Date.now() && Date.parse(e.start) < Date.now() + 36 * 3600_000))
const shopping = computed(() => today.value?.lists.shopping.filter((i) => !i.done).length ?? 0)
const todo = computed(() => today.value?.lists.todo.filter((i) => !i.done).length ?? 0)
const tick = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
onMounted(() => (ticker = setInterval(() => (tick.value = Date.now()), 1000)))
onBeforeUnmount(() => clearInterval(ticker))
function left(iso: string) {
  const s = Math.max(0, Math.round((Date.parse(iso) - tick.value) / 1000))
  return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// The answer to "so what does it do?"
const abilities = [
  { icon: Timer, title: 'Timers, alarms and reminders', text: '“Remind me in ten minutes to check the oven.” Named timers count down on its chest, and it keeps ringing until you tap its head.', to: '/today' },
  { icon: CalendarDays, title: 'Knows your day', text: 'A morning briefing, a nudge before each meeting, and “put lunch with Sam in my calendar on Friday”.', to: '/integrations' },
  { icon: CloudSun, title: 'Weather at a glance', text: 'The sky and temperature live on its chest or clock face, and it warns you before it rains.', to: '/integrations' },
  { icon: BellRing, title: 'As loud as you want', text: 'Mute, soft, visual only or do not disturb, by voice or with one tap. At night it dims and whispers by itself.', to: '/sound' },
  { icon: ListChecks, title: 'Lists and things to remember', text: '“Add milk to the shopping list.” “Remember that the spare key is in the blue pot.”', to: '/today' },
  { icon: Target, title: 'Helps you focus', text: 'A focus session with a countdown and a break after it, plus gentle reminders to stretch and drink water.', to: '/today' },
  { icon: PartyPopper, title: 'A character of its own', text: 'It fidgets, has moods, likes a pat on the head, celebrates Fridays and misses you when you are gone.', to: '/quirks' },
  { icon: Mic, title: 'Its own robot voice', text: 'Eight robot voice effects to tune, or bring your own voice. Six personalities, or write one.', to: '/voice' },
  { icon: MessageCircle, title: 'Proper conversation', text: 'With an AI key it chats about anything and can set reminders and add to your lists while it talks.', to: '/ai' },
]

const online = computed(() => robots.value?.filter((r) => r.online).length ?? 0)
const hour = new Date().getHours()
const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
const face = computed(() => settings.value?.face)
const mono = computed(() => settings.value?.chest.driver === 'max7219')
/** A resting robot shows its clock face; so does its card. */
function clockFor(r: RobotSummary) {
  const c = settings.value?.clock
  if (!c) return null
  const key = (r.overrides.clockFace as string) || c.face
  return { face: key, colors: clockPalette(key, c.matchFace, faceLook(face.value, r.overrides)), options: c, timeZone: c.timeZone }
}

// The robot in the hero waves hello when the page opens.
const heroGesture = ref<string | null>(null)
onMounted(() => setTimeout(() => (heroGesture.value = 'wave'), 600))

// Quick things to send from a robot's card, without opening it.
const quick: { label: string; icon: unknown; command: Command; look: { expression?: string; gesture?: string; chest?: string } }[] = [
  { label: 'Smile', icon: Smile, command: { type: 'expression', name: 'happy', seconds: 6 }, look: { expression: 'happy' } },
  { label: 'Wave', icon: Hand, command: { type: 'gesture', name: 'wave' }, look: { gesture: 'wave' } },
  { label: 'Love', icon: Heart, command: { type: 'expression', name: 'love', seconds: 6 }, look: { expression: 'love', chest: 'love' } },
]
const flash = reactive(new Map<string, { expression?: string; gesture?: string; chest?: string }>())
async function send(r: RobotSummary, q: (typeof quick)[number]) {
  flash.set(r.id, { ...q.look })
  setTimeout(() => flash.delete(r.id), 4000)
  if (q.look.chest) api(`/api/robots/${r.id}/commands`, { method: 'POST', body: { type: 'chest', name: q.look.chest, seconds: 6 } })
  if (await api(`/api/robots/${r.id}/commands`, { method: 'POST', body: q.command })) useToast().good(r.online ? `${q.label}: sent to ${r.name}.` : `${r.name} is offline; it will ${q.label.toLowerCase()} when it's back.`)
}
const modeLabel: Record<string, string> = { idle: 'Idle', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', sleeping: 'Asleep', clock: 'Resting' }
const version = (v: string | null) => (v && /^\d/.test(v) ? `v${v}` : v ?? '?')

// Robots that are behind on firmware (or in the middle of catching up) get a card at the top.
const { updates, refresh: refreshUpdates } = useUpdates()
usePoll(refreshUpdates, 10_000)
const behind = computed(() => updates.value?.robots.filter((r) => r.state === 'wifi' || r.state === 'cable' || (r.progress && r.progress.state !== 'done')) ?? [])

// What's new, shown once per version in this browser.
const appVersion = useRuntimeConfig().public.version as string
const seenVersion = ref(appVersion)
onMounted(() => (seenVersion.value = localStorage.getItem('pico-seen-version') ?? ''))
const fresh = computed(() => (seenVersion.value !== appVersion ? releases.find((r) => r.version === appVersion) : undefined))
function seen() {
  localStorage.setItem('pico-seen-version', appVersion)
  seenVersion.value = appVersion
}

// Finish setting up: the things on the check-up that aren't done, until you hide the list.
interface Check { key: string; label: string; state: 'good' | 'warn' | 'bad' | 'off'; detail: string; to?: string; setup?: boolean }
const checks = ref<Check[]>([])
const hideSetup = ref(true)
onMounted(async () => {
  hideSetup.value = localStorage.getItem('pico-hide-setup') === '1'
  checks.value = (await $fetch<{ checks: Check[] }>('/api/checkup').catch(() => null))?.checks ?? []
})
const setup = computed(() => checks.value.filter((c) => c.setup))
const setupDone = computed(() => setup.value.filter((c) => c.state === 'good').length)
function dismissSetup() {
  localStorage.setItem('pico-hide-setup', '1')
  hideSetup.value = true
}
</script>

<template>
  <div>
    <!-- After an update: what is new, once -->
    <div v-if="behind.length" class="mb-6 space-y-3"><RobotUpdateCard v-for="b in behind" :key="b.id" :robot-id="b.id" /></div>
    <Card v-if="fresh" class="mb-6 gap-3 border-primary/40 px-5 py-5 sm:px-6">
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-xs font-bold tracking-wide text-primary uppercase">New in {{ fresh.version }}</p>
          <h2 class="text-lg font-extrabold">{{ fresh.title }}</h2>
        </div>
        <Button variant="ghost" size="sm" @click="seen">Got it</Button>
      </div>
      <ul class="grid gap-x-6 gap-y-1.5 text-sm md:grid-cols-2">
        <li v-for="i in fresh.items" :key="i.what" class="flex gap-2">
          <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
          <span>{{ i.what }} <NuxtLink v-if="i.to" :to="i.to" class="font-semibold whitespace-nowrap text-primary">Have a look</NuxtLink></span>
        </li>
      </ul>
      <p v-if="fresh.note" class="rounded-xl bg-muted/60 px-3 py-2 text-sm text-muted-foreground">{{ fresh.note }}</p>
    </Card>

    <!-- Hero -->
    <section class="hero-gradient relative mb-10 overflow-hidden rounded-[2rem] border p-6 sm:p-10">
      <div class="grid items-center gap-8 md:grid-cols-[1fr_auto]">
        <div>
          <p class="mb-2 text-sm font-bold text-primary">{{ greeting }}{{ settings?.ai.ownerName ? `, ${settings.ai.ownerName}` : '' }} 👋</p>
          <h1 class="text-4xl font-extrabold tracking-tight sm:text-5xl">
            Your <span class="text-gradient">pico-bots</span>
          </h1>
          <p class="mt-3 max-w-lg text-muted-foreground">
            <template v-if="robots?.length">{{ robots.length }} robot{{ robots.length === 1 ? '' : 's' }}, {{ online }} online right now. Tap one to make it smile, talk or wave.</template>
            <template v-else>Little desk companions with a face, a heart and a voice. Build one, flash it, and it will appear here.</template>
          </p>
          <div class="mt-6 flex flex-wrap gap-3">
            <Button as-child size="lg" class="rounded-xl"><NuxtLink to="/robots/add"><Plus /> Add a robot</NuxtLink></Button>
            <Button as-child size="lg" variant="outline" class="rounded-xl"><NuxtLink to="/firmware"><Cpu /> Build & flash</NuxtLink></Button>
          </div>
        </div>
        <div class="mx-auto">
          <RobotPreview
            :size="220"
            :expression="robots?.length ? face?.idleExpression : 'happy'"
            :chest="settings?.chest.idleAnimation ?? 'heartbeat'"
            :look="faceLook(face)"
            :shell="face?.shell"
            :gesture="heroGesture"
            :mono="mono"
          />
        </div>
      </div>
    </section>

    <!-- Finish setting up -->
    <Card v-if="!hideSetup && setup.length && setupDone < setup.length" class="mb-10 gap-3 px-5 py-5 sm:px-6">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 class="text-lg font-extrabold">Finish setting up</h2>
          <p class="text-sm text-muted-foreground">{{ setupDone }} of {{ setup.length }} done. None of these are required: skip what you don't want.</p>
        </div>
        <Button variant="ghost" size="sm" @click="dismissSetup">Hide</Button>
      </div>
      <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <NuxtLink v-for="c in setup" :key="c.key" :to="c.to ?? '/about'" class="flex items-start gap-3 rounded-2xl border bg-background/40 px-3.5 py-3 transition hover:border-primary">
          <component :is="c.state === 'good' ? CircleCheck : Circle" class="mt-0.5 size-5 shrink-0" :class="c.state === 'good' ? 'text-good' : c.state === 'bad' ? 'text-warn' : 'text-muted-foreground'" />
          <span class="min-w-0"><span class="block text-sm font-bold">{{ c.label }}</span><span class="block text-xs text-muted-foreground">{{ c.detail }}</span></span>
        </NuxtLink>
      </div>
    </Card>

    <!-- Today, at a glance -->
    <div v-if="today" class="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card class="justify-center gap-2 px-5 py-4 sm:col-span-2">
        <p class="flex items-center gap-2 text-xs font-bold tracking-wide text-muted-foreground uppercase"><BellRing class="size-4 text-primary" /> Sound</p>
        <div class="flex flex-wrap items-center gap-2">
          <button
            v-for="m in soundModes"
            :key="m.key"
            type="button"
            class="rounded-full border px-3 py-1 text-sm font-bold transition-colors"
            :class="today.sound.mode === m.key ? 'border-primary bg-primary/10 text-primary' : 'bg-background/40 hover:border-primary/50'"
            :aria-pressed="today.sound.mode === m.key"
            @click="setSound({ mode: m.key })"
          >
            {{ m.label }}
          </button>
          <button
            type="button"
            class="ml-auto inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-bold transition-colors"
            :class="today.sound.muted ? 'border-destructive/40 bg-destructive/15 text-destructive' : 'bg-background/40 hover:border-primary/50'"
            :aria-pressed="today.sound.muted"
            @click="setSound({ muted: !today.sound.muted })"
          >
            <VolumeX v-if="today.sound.muted" class="size-4" /><Volume2 v-else class="size-4" /> {{ today.sound.muted ? 'Muted' : 'Mute' }}
          </button>
        </div>
        <p class="text-xs text-muted-foreground">{{ today.sound.night ? 'Night mode is on: quieter and dimmer. ' : '' }}Volume, brightness and what counts as an alert are on <NuxtLink to="/sound" class="font-semibold text-primary">Sound &amp; alerts</NuxtLink>.</p>
      </Card>
      <NuxtLink to="/today" class="group">
        <Card class="h-full justify-center gap-2 px-5 py-4 transition-colors group-hover:border-primary/50">
          <p class="flex items-center gap-2 text-xs font-bold tracking-wide text-muted-foreground uppercase"><AlarmClock class="size-4 text-primary" /> Coming up</p>
          <p v-if="nextTimer" class="text-sm font-bold"><Timer class="mr-1 inline size-4" /><span class="capitalize">{{ nextTimer.text || 'Timer' }}</span>: <span class="font-mono tabular-nums">{{ left(nextTimer.dueAt) }}</span></p>
          <p v-if="nextReminder" class="truncate text-sm"><Bell class="mr-1 inline size-4" />{{ time(nextReminder.dueAt) }} · {{ nextReminder.text || (nextReminder.kind === 'alarm' ? 'Alarm' : 'Reminder') }}</p>
          <p v-if="nextEvent" class="truncate text-sm"><CalendarDays class="mr-1 inline size-4" />{{ time(nextEvent.start) }} · {{ nextEvent.title }}</p>
          <p v-if="!nextTimer && !nextReminder && !nextEvent" class="text-sm text-muted-foreground">Nothing on. Set a timer or a reminder.</p>
        </Card>
      </NuxtLink>
      <NuxtLink to="/today" class="group">
        <Card class="h-full justify-center gap-2 px-5 py-4 transition-colors group-hover:border-primary/50">
          <p class="flex items-center gap-2 text-xs font-bold tracking-wide text-muted-foreground uppercase"><ListChecks class="size-4 text-primary" /> Lists and notes</p>
          <p class="text-sm"><span class="font-bold">{{ shopping }}</span> to buy · <span class="font-bold">{{ todo }}</span> to do · <span class="font-bold">{{ today.memories.length }}</span> remembered</p>
          <p v-if="today.weather" class="truncate text-sm text-muted-foreground">{{ weatherEmoji[today.weather.icon as keyof typeof weatherEmoji] ?? "" }} {{ today.weather.temp }}°<template v-if="today.weather.hi !== null"> · high {{ today.weather.hi }}°, low {{ today.weather.lo }}°</template></p>
        </Card>
      </NuxtLink>
    </div>

    <!-- Robots -->
    <div v-if="robots === null" class="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      <div v-for="i in 3" :key="i" class="h-72 animate-pulse rounded-2xl bg-muted/60" />
    </div>
    <div v-else-if="robots.length" class="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      <NuxtLink v-for="r in robots" :key="r.id" :to="`/robots/${r.id}`" class="group">
        <Card class="h-full gap-4 py-5 transition-all group-hover:-translate-y-1 group-hover:shadow-xl group-hover:shadow-primary/10">
          <div class="flex items-start justify-between px-5">
            <div>
              <h3 class="text-lg font-extrabold">{{ r.name }}</h3>
              <p class="text-xs text-muted-foreground">{{ boardName(r.board) ?? 'Unknown board' }} · {{ version(r.firmware) }}<template v-if="r.online"> · {{ modeLabel[r.state.mode ?? 'idle'] ?? r.state.mode }}</template></p>
            </div>
            <StatusPill :online="r.online" />
          </div>
          <div class="flex justify-center">
            <RobotPreview
              :size="150"
              :expression="flash.get(r.id)?.expression ?? (r.state.expression && r.state.expression !== 'neural' && r.state.expression !== 'text' ? r.state.expression : face?.idleExpression)"
              :thinking="!flash.has(r.id) && r.state.mode === 'thinking'"
              :chest="flash.get(r.id)?.chest ?? r.state.chest ?? 'heartbeat'"
              :gesture="flash.get(r.id)?.gesture"
              :look="faceLook(face, r.overrides)"
              :shell="(r.overrides.shell as string) ?? face?.shell"
              :mono="mono"
              :offline="!r.online"
              :clock="!flash.has(r.id) && r.online && r.state.expression === 'clock' ? clockFor(r) : null"
            />
          </div>
          <div class="flex justify-center gap-1.5 px-5">
            <button
              v-for="q in quick"
              :key="q.label"
              type="button"
              class="inline-flex items-center gap-1 rounded-full border bg-background/60 px-3 py-1 text-xs font-bold transition-colors hover:border-primary/60 hover:text-primary"
              @click.prevent.stop="send(r, q)"
            >
              <component :is="q.icon" class="size-3.5" /> {{ q.label }}
            </button>
          </div>
          <div class="grid grid-cols-3 gap-2 px-5 text-center text-xs">
            <div class="rounded-xl bg-muted/60 p-2">
              <Activity class="mx-auto mb-1 size-4 text-primary" />
              <p class="font-bold">{{ ago(r.lastActive) }}</p>
              <p class="text-muted-foreground">last active</p>
            </div>
            <div class="rounded-xl bg-muted/60 p-2">
              <Clock class="mx-auto mb-1 size-4 text-primary" />
              <p class="font-bold">{{ r.online ? 'now' : ago(r.lastSeen) }}</p>
              <p class="text-muted-foreground">last online</p>
            </div>
            <div class="rounded-xl bg-muted/60 p-2">
              <Wifi class="mx-auto mb-1 size-4 text-primary" />
              <p class="font-bold">{{ r.state.rssi ? `${r.state.rssi} dBm` : '–' }}</p>
              <p class="text-muted-foreground">signal</p>
            </div>
          </div>
        </Card>
      </NuxtLink>
    </div>
    <Card v-else class="items-center px-6 py-12 text-center">
      <p class="text-5xl">🤖</p>
      <h2 class="text-xl font-extrabold">No robots yet</h2>
      <p class="max-w-md text-muted-foreground">
        Start on <NuxtLink to="/firmware" class="font-semibold text-primary">Build & flash</NuxtLink> to get the code onto your board. When it switches on, it shows a 4-digit code on its face: type that in under
        <NuxtLink to="/robots/add" class="font-semibold text-primary">Add a robot</NuxtLink>.
      </p>
      <p class="text-xs text-muted-foreground">No hardware yet? <code class="rounded bg-muted px-1.5 py-0.5">pnpm sim</code> runs a pretend robot that pairs and responds just like a real one.</p>
    </Card>

    <!-- What it can do -->
    <section class="mt-12">
      <h2 class="text-2xl font-extrabold tracking-tight">What your robot can do</h2>
      <p class="mt-1 max-w-2xl text-muted-foreground">Besides sitting on the desk and looking cute. The full list of things to say is on <NuxtLink to="/commands" class="font-semibold text-primary">Things to say</NuxtLink>.</p>
      <div class="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <NuxtLink v-for="a in abilities" :key="a.title" :to="a.to" class="group">
          <Card class="h-full flex-row items-start gap-3 px-4 py-4 transition-colors group-hover:border-primary/50">
            <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><component :is="a.icon" class="size-5" /></span>
            <div class="min-w-0">
              <p class="font-extrabold">{{ a.title }}</p>
              <p class="mt-0.5 text-sm text-muted-foreground">{{ a.text }}</p>
            </div>
          </Card>
        </NuxtLink>
      </div>
    </section>
  </div>
</template>
