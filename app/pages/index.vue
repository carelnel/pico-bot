<script setup lang="ts">
import { releases } from '~~/shared/whatsnew'
import { boardName } from '~~/shared/boards'
import { Activity, AlarmClock, ArrowRight, Check, ChevronDown, Circle, CircleCheck, Bell, BellRing, CalendarDays, Clock, CloudSun, Cpu, DoorOpen, Gift, Hand, Heart, ListChecks, MessageCircle, Mic, MonitorPlay, PartyPopper, Plug, Plus, ScanFace, Smile, Target, Timer, Volume2, VolumeX, Wifi } from '@lucide/vue'
import type { Command, RobotSummary } from '~~/shared/protocol'
import { ago } from '~/lib/time'
import { faceLook, soundModes } from '~~/shared/settings'
import { weatherEmoji } from '~~/shared/weather'

const { settings, load: loadSettings } = useSettings()
const { robots: all, refresh: refreshRobots } = useRobots()
usePoll(refreshRobots, 3000)
const robots = computed(() => all.value?.filter((r) => !r.virtual) ?? null)
// The virtual robot lives in a browser window, not on a desk: it gets its own small card and is not counted.
const virtual = computed(() => all.value?.find((r) => r.virtual) ?? null)

// By room, the virtual one counts too while its window is open: it can be told things and muted like the rest.
const inRooms = computed(() => (all.value ?? []).filter((r) => !r.virtual || r.online))

useHead({ title: 'My robots · Pico-Bot' })

// Robots that are switched on and showing a code, waiting to be paired: the code can be typed right here.
const waiting = ref<RobotSummary[]>([])
const codes = reactive<Record<string, string>>({})
const likes = reactive<Record<string, string>>({})
const pairing = ref<string | null>(null)
usePoll(async () => {
  const d = await $fetch<{ pending: RobotSummary[] }>('/api/discovery').catch(() => null)
  if (d) waiting.value = d.pending
}, 4000)
async function pair(r: RobotSummary) {
  pairing.value = r.id
  const done = await api<RobotSummary>(`/api/discovery/${r.id}`, { method: 'POST', body: { code: codes[r.id] ?? '', name: r.name, ...(likes[r.id] ? { copyFrom: likes[r.id] } : {}) } })
  pairing.value = null
  if (done) {
    await Promise.all([loadSettings(), refreshRobots()])
    useToast().good(`${done.name} is paired! Say hello 👋`)
    await navigateTo(`/robots/${done.id}`)
  }
}
const steps = [
  { icon: Cpu, title: 'Build it and copy its files', text: 'Pick your board, see the wiring and download the robot\'s files with your Wi-Fi already in them.', to: '/firmware', go: 'Build & flash' },
  { icon: Plug, title: 'Switch it on', text: 'It joins your Wi-Fi, finds this server by itself and shows a 4-digit code on its face.' },
  { icon: ScanFace, title: 'Type the code', text: 'It turns up on this page. Type the code, and it is yours.', to: '/robots/add', go: 'Add a robot' },
]

// What is going on today, for the strip under the robots.
const { today, refresh } = useToday()
usePoll(refresh, 5000)
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: today.value?.timeZone }).toLowerCase()
// Each robot has its own sound mode and mute.
const soundOf = (id: string) => today.value?.robots.find((r) => r.id === id)?.sound
const modeOf = (id: string) => soundModes.find((m) => m.key === soundOf(id)?.mode)
async function toggleMute(r: RobotSummary) {
  const muted = !soundOf(r.id)?.muted
  if (!(await api('/api/sound', { method: 'POST', body: { muted, robot: r.id } }))) return
  await Promise.all([refresh(), loadSettings()])
  useToast().good(muted ? `${r.name} is muted.` : `${r.name} may speak again.`)
}
const allMuted = computed(() => Boolean(robots.value?.length && robots.value.every((r) => soundOf(r.id)?.muted)))
async function muteAll() {
  const muted = !allMuted.value
  if (!(await api('/api/sound', { method: 'POST', body: { muted } }))) return
  await Promise.all([refresh(), loadSettings()])
  useToast().good(muted ? 'Every robot is muted.' : 'They may all speak again.')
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
// Each card shows what its robot is showing: the face it wears today, its clock while it rests, its mouth while it talks.
const { view } = useRobotView()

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
const modeLabel: Record<string, string> = { idle: 'Idle', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', sleeping: 'Asleep', clock: 'Resting', rescue: 'Rescue mode' }
/** Signal strength in a word; the number itself is on the robot's page and under Diagnostics. */
const signalWord = (rssi: number) => (rssi >= -60 ? 'strong' : rssi >= -72 ? 'good' : rssi >= -80 ? 'weak' : 'very weak')
const version = (v: string | null) => (v && /^\d/.test(v) ? `v${v}` : v ?? '?')

// Robots that are behind on firmware (or in the middle of catching up) get a card at the top.
const { updates, refresh: refreshUpdates } = useUpdates()
usePoll(refreshUpdates, 10_000)
const rescued = computed(() => (robots.value ?? []).filter((r) => r.online && r.state.mode === 'rescue'))
const behind = computed(() => updates.value?.robots.filter((r) => r.state === 'wifi' || r.state === 'cable' || (r.progress && r.progress.state !== 'done')) ?? [])

// What's new, shown once per version in this browser.
const appVersion = useRuntimeConfig().public.version as string
const seenVersion = ref(appVersion)
onMounted(() => (seenVersion.value = localStorage.getItem('pico-seen-version') ?? ''))
const fresh = computed(() => (seenVersion.value !== appVersion ? releases.find((r) => r.version === appVersion) : undefined))
const showNew = ref(false)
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
const setupLeft = computed(() => setup.value.filter((c) => c.state !== 'good'))
const setupDone = computed(() => setup.value.filter((c) => c.state === 'good').length)
function dismissSetup() {
  localStorage.setItem('pico-hide-setup', '1')
  hideSetup.value = true
}
</script>

<template>
  <div>
    <!-- First use: nothing paired yet -->
    <section v-if="robots && !robots.length" class="hero-gradient relative mb-8 overflow-hidden rounded-[2rem] border p-6 sm:p-10">
      <div class="grid items-center gap-8 md:grid-cols-[1fr_auto]">
        <div>
          <p class="mb-2 text-sm font-bold text-primary">{{ greeting }}{{ settings?.ai.ownerName ? `, ${settings.ai.ownerName}` : '' }} 👋</p>
          <h1 class="text-4xl font-extrabold tracking-tight text-balance sm:text-5xl">Let's bring your <span class="text-gradient">pico-bot</span> to life</h1>
          <p class="mt-3 max-w-lg text-pretty text-muted-foreground">A little desk companion with a face, a heart and a voice. The server is up and running; three steps and your robot is on this page.</p>
          <div class="mt-6 flex flex-wrap gap-3">
            <Button as-child size="lg" class="rounded-xl"><NuxtLink to="/firmware"><Cpu /> Start building</NuxtLink></Button>
            <Button as-child size="lg" variant="outline" class="rounded-xl"><NuxtLink to="/robots/add"><Plus /> I have one switched on</NuxtLink></Button>
            <Button as-child size="lg" variant="outline" class="rounded-xl"><NuxtLink to="/virtual"><MonitorPlay /> {{ virtual ? 'Open the virtual robot' : 'Try a virtual robot' }}</NuxtLink></Button>
          </div>
        </div>
        <div class="mx-auto max-md:-order-1">
          <RobotPreview :size="200" expression="happy" :chest="settings?.chest.idleAnimation ?? 'heartbeat'" :look="faceLook(face)" :shell="face?.shell" :gesture="heroGesture" :mono="mono" />
        </div>
      </div>
      <ol class="mt-8 grid gap-3 md:grid-cols-3">
        <li v-for="(s, i) in steps" :key="s.title" class="rounded-2xl border bg-background/50 px-4 py-4">
          <p class="flex items-center gap-2 text-xs font-bold tracking-wider text-muted-foreground uppercase"><span class="flex size-7 items-center justify-center rounded-full bg-primary text-sm text-primary-foreground">{{ i + 1 }}</span><component :is="s.icon" class="size-4 text-primary" /></p>
          <p class="mt-2 font-extrabold">{{ s.title }}</p>
          <p class="mt-0.5 text-sm text-muted-foreground">{{ s.text }}</p>
          <NuxtLink v-if="s.to" :to="s.to" class="mt-2 inline-flex items-center gap-1 text-sm font-bold text-primary">{{ s.go }} <ArrowRight class="size-4" /></NuxtLink>
        </li>
      </ol>
      <p class="mt-4 text-xs text-muted-foreground">No parts yet? The <NuxtLink to="/virtual" class="font-semibold text-primary">virtual robot</NuxtLink> runs in this browser, with a face, a chest, arms and a voice, so you can try everything while you wait.</p>
    </section>

    <!-- Robots are here: a short hello, then straight to them -->
    <div v-else class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="mb-1 text-sm font-bold text-primary">{{ greeting }}{{ settings?.ai.ownerName ? `, ${settings.ai.ownerName}` : '' }} 👋</p>
        <h1 class="text-3xl font-extrabold tracking-tight sm:text-4xl">Your <span class="text-gradient">pico-bots</span></h1>
        <p v-if="robots" class="mt-1 text-muted-foreground">{{ robots.length }} robot{{ robots.length === 1 ? '' : 's' }}, {{ online === robots.length ? (online === 1 ? 'online' : online === 2 ? 'both online' : 'all online') : `${online} online` }}. Tap one to play with it.</p>
        <div v-else class="skeleton mt-2 h-5 w-64" />
      </div>
    </div>

    <!-- Switched on and showing a code: pair it without leaving the page -->
    <div v-if="waiting.length" class="mb-6 space-y-3">
      <form v-for="w in waiting" :key="w.id" class="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-primary/50 bg-primary/10 px-5 py-4" @submit.prevent="pair(w)">
        <span class="relative flex size-3 shrink-0"><span class="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" /><span class="relative inline-flex size-3 rounded-full bg-primary" /></span>
        <div class="min-w-0 flex-1 basis-56">
          <p class="font-bold">{{ w.name }} is switched on and waiting to be paired</p>
          <p v-if="w.again" class="text-sm font-semibold">You already have this robot. Pair it again only if it was reset and is showing this code on its own face.</p>
          <p class="text-sm text-muted-foreground">Type the four digits on its face. That proves it is the robot in front of you.</p>
        </div>
        <Select v-if="robots?.length" v-model="likes[w.id]" class="h-11 w-auto max-w-full" :aria-label="`What ${w.name} starts with`">
          <option :value="undefined">Start fresh</option>
          <option v-for="r in robots" :key="r.id" :value="r.id">Start with {{ r.name }}'s settings</option>
        </Select>
        <div class="flex items-center gap-2">
          <Input v-model="codes[w.id]" inputmode="numeric" maxlength="4" placeholder="0000" autocomplete="off" :aria-label="`Code on ${w.name}'s face`" class="h-11 w-32 bg-background/60 text-center font-mono text-xl tracking-[0.4em]" />
          <Button type="submit" size="lg" class="h-11 rounded-xl" :disabled="(codes[w.id] ?? '').length !== 4 || pairing === w.id"><Check /> Pair</Button>
        </div>
      </form>
    </div>

    <!-- A robot that is behind on firmware, or catching up right now -->
    <div v-if="rescued.length" class="mb-6 space-y-3"><RobotRescueCard v-for="r in rescued" :key="r.id" :robot-id="r.id" :name="r.name" /></div>
    <div v-if="behind.length" class="mb-6 space-y-3"><UpdateAllCard /><RobotUpdateCard v-for="(b, i) in behind" :key="b.id" :robot-id="b.id" :brief="i > 0" /></div>

    <!-- Robots -->
    <div v-if="robots === null" class="mb-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading your robots">
      <div v-for="i in 2" :key="i" class="skeleton h-80" />
    </div>
    <div v-else-if="robots.length" class="mb-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      <NuxtLink v-for="r in robots" :key="r.id" :to="`/robots/${r.id}`" class="group rounded-2xl">
        <Card class="h-full gap-4 py-5 transition-all group-hover:-translate-y-1 group-hover:border-primary/40 group-hover:shadow-xl group-hover:shadow-primary/10">
          <div class="flex items-start justify-between gap-3 px-5">
            <div class="min-w-0">
              <h2 class="truncate text-lg font-extrabold" data-no-section>{{ r.name }}</h2>
              <p class="truncate text-xs text-muted-foreground">{{ boardName(r.board) ?? 'Unknown board' }} · {{ version(r.firmware) }}<template v-if="r.online"> · {{ modeLabel[r.state.mode ?? 'idle'] ?? r.state.mode }}</template></p>
              <p v-if="r.room" class="mt-0.5 flex items-center gap-1 truncate text-xs font-semibold"><DoorOpen class="size-3.5 text-primary" /> {{ r.room }}</p>
            </div>
            <StatusPill :online="r.online" />
          </div>
          <div class="flex justify-center">
            <RobotPreview
              :size="150"
              v-bind="view(r)"
              :expression="flash.get(r.id)?.expression ?? view(r).expression"
              :thinking="!flash.has(r.id) && view(r).thinking"
              :chest="flash.get(r.id)?.chest ?? view(r).chest"
              :gesture="flash.get(r.id)?.gesture"
              :clock="flash.has(r.id) ? null : view(r).clock"
              :picture="flash.has(r.id) ? null : view(r).picture"
              :song="flash.has(r.id) ? null : view(r).song"
            />
          </div>
          <div class="flex justify-center gap-1.5 px-5">
            <button
              v-for="q in quick"
              :key="q.label"
              type="button"
              class="inline-flex items-center gap-1 rounded-full border bg-background/60 px-3 py-1.5 text-xs font-bold transition-colors hover:border-primary/60 hover:text-primary"
              :aria-label="`${q.label}: ${r.name}`"
              @click.prevent.stop="send(r, q)"
            >
              <component :is="q.icon" class="size-3.5" /> {{ q.label }}
            </button>
            <button
              type="button"
              class="inline-flex items-center rounded-full border px-2.5 py-1.5 transition-colors"
              :class="soundOf(r.id)?.muted ? 'border-destructive/40 bg-destructive/15 text-destructive' : 'bg-background/60 hover:border-primary/60 hover:text-primary'"
              :aria-pressed="Boolean(soundOf(r.id)?.muted)"
              :aria-label="soundOf(r.id)?.muted ? `Unmute ${r.name}` : `Mute ${r.name}`"
              :title="soundOf(r.id)?.muted ? 'Muted. Tap to unmute' : 'Mute'"
              @click.prevent.stop="toggleMute(r)"
            >
              <VolumeX v-if="soundOf(r.id)?.muted" class="size-3.5" /><Volume2 v-else class="size-3.5" />
            </button>
          </div>
          <dl class="grid grid-cols-3 gap-2 px-5 text-center text-xs">
            <div class="rounded-xl bg-muted/60 p-2">
              <Activity class="mx-auto mb-1 size-4 text-primary" />
              <dd class="font-bold">{{ ago(r.lastActive) }}</dd>
              <dt class="text-muted-foreground">last active</dt>
            </div>
            <div class="rounded-xl bg-muted/60 p-2">
              <Clock class="mx-auto mb-1 size-4 text-primary" />
              <dd class="font-bold">{{ r.online ? 'now' : ago(r.lastSeen) }}</dd>
              <dt class="text-muted-foreground">last online</dt>
            </div>
            <div class="rounded-xl bg-muted/60 p-2">
              <Wifi class="mx-auto mb-1 size-4 text-primary" />
              <dd class="font-bold">{{ r.online && r.state.rssi ? signalWord(r.state.rssi) : '–' }}</dd>
              <dt class="text-muted-foreground">Wi-Fi</dt>
            </div>
          </dl>
        </Card>
      </NuxtLink>
      <NuxtLink v-if="virtual" to="/virtual" class="group rounded-2xl">
        <Card class="h-full items-center justify-center gap-3 border-dashed px-6 py-6 text-center transition-all group-hover:-translate-y-1 group-hover:border-primary/40">
          <div class="flex items-center gap-2">
            <h2 class="text-lg font-extrabold" data-no-section>{{ virtual.name }}</h2>
            <span class="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary">Virtual</span>
          </div>
          <RobotPreview :size="110" v-bind="view(virtual)" />
          <p class="max-w-56 text-xs text-muted-foreground">{{ virtual.online ? 'Switched on in a browser window.' : 'Lives in this browser. Open it to switch it on.' }} It is not counted with your real robots.</p>
        </Card>
      </NuxtLink>
      <NuxtLink to="/robots/add" class="group flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-8 text-center text-muted-foreground transition-colors hover:border-primary/60 hover:text-primary">
        <span class="flex size-12 items-center justify-center rounded-2xl bg-muted transition-colors group-hover:bg-primary/15"><Plus class="size-6" /></span>
        <span class="font-bold">Add another robot</span>
        <span class="max-w-52 text-xs">Switch it on and it turns up here with a code on its face.</span>
      </NuxtLink>
    </div>

    <RoomsCard v-if="inRooms.length > 1 || inRooms.some((r) => r.room)" :robots="inRooms" class="mb-8" />

    <!-- Today, at a glance -->
    <div v-if="today" class="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card v-if="robots?.length" class="justify-center gap-2 px-5 py-4 sm:col-span-2">
        <p class="flex items-center gap-2 text-xs font-bold tracking-wide text-muted-foreground uppercase"><BellRing class="size-4 text-primary" /> Sound</p>
        <div class="flex flex-wrap items-center gap-2">
          <NuxtLink
            v-for="r in robots"
            :key="r.id"
            :to="`/sound?robot=${r.id}`"
            class="inline-flex items-center gap-1.5 rounded-full border bg-background/40 px-3 py-1 text-sm transition-colors hover:border-primary/50"
          >
            <VolumeX v-if="soundOf(r.id)?.muted" class="size-4 text-destructive" /><Volume2 v-else class="size-4 text-primary" />
            <span class="font-bold">{{ r.name }}</span>
            <span class="text-muted-foreground">{{ soundOf(r.id)?.muted ? 'Muted' : `${modeOf(r.id)?.label ?? ''}${soundOf(r.id)?.night ? ', night' : ''}` }}</span>
          </NuxtLink>
          <button
            type="button"
            class="ml-auto inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-bold transition-colors"
            :class="allMuted ? 'border-destructive/40 bg-destructive/15 text-destructive' : 'bg-background/40 hover:border-primary/50'"
            :aria-pressed="allMuted"
            @click="muteAll"
          >
            <VolumeX v-if="!allMuted" class="size-4" /><Volume2 v-else class="size-4" /> {{ allMuted ? 'Unmute' : 'Mute' }}{{ robots.length > 1 ? ' all' : '' }}
          </button>
        </div>
        <p class="text-xs text-muted-foreground">Each robot has its own volume, brightness and alerts. Tap one to change them.</p>
      </Card>
      <NuxtLink to="/today" class="group rounded-2xl">
        <Card class="h-full justify-center gap-2 px-5 py-4 transition-colors group-hover:border-primary/50">
          <p class="flex items-center gap-2 text-xs font-bold tracking-wide text-muted-foreground uppercase"><AlarmClock class="size-4 text-primary" /> Coming up</p>
          <p v-if="nextTimer" class="text-sm font-bold"><Timer class="mr-1 inline size-4" /><span class="capitalize">{{ nextTimer.text || 'Timer' }}</span>: <span class="font-mono tabular-nums">{{ left(nextTimer.dueAt) }}</span></p>
          <p v-if="nextReminder" class="truncate text-sm"><Bell class="mr-1 inline size-4" />{{ time(nextReminder.dueAt) }} · <span data-private>{{ nextReminder.text || (nextReminder.kind === 'alarm' ? 'Alarm' : 'Reminder') }}</span></p>
          <p v-if="nextEvent" class="truncate text-sm"><CalendarDays class="mr-1 inline size-4" />{{ time(nextEvent.start) }} · <span data-private>{{ nextEvent.title }}</span></p>
          <p v-if="!nextTimer && !nextReminder && !nextEvent" class="text-sm text-muted-foreground">Nothing on. Set a timer or a reminder.</p>
        </Card>
      </NuxtLink>
      <NuxtLink to="/today#lists" class="group rounded-2xl">
        <Card class="h-full justify-center gap-2 px-5 py-4 transition-colors group-hover:border-primary/50">
          <p class="flex items-center gap-2 text-xs font-bold tracking-wide text-muted-foreground uppercase"><ListChecks class="size-4 text-primary" /> Lists and notes</p>
          <p class="text-sm"><span class="font-bold">{{ shopping }}</span> to buy · <span class="font-bold">{{ todo }}</span> to do · <span class="font-bold">{{ today.memories.length }}</span> remembered</p>
          <p v-if="today.weather" class="truncate text-sm text-muted-foreground">{{ weatherEmoji[today.weather.icon as keyof typeof weatherEmoji] ?? "" }} {{ today.weather.temp }}°<template v-if="today.weather.hi !== null"> · high {{ today.weather.hi }}°, low {{ today.weather.lo }}°</template></p>
        </Card>
      </NuxtLink>
    </div>

    <!-- After an update: what is new, once. One line until you ask for more. -->
    <Card v-if="fresh" class="mb-8 gap-3 border-primary/40 px-5 py-4 sm:px-6">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary"><Gift class="size-5" /></span>
        <div class="min-w-0 flex-1 basis-56">
          <p class="text-xs font-bold tracking-wide text-primary uppercase">New in {{ fresh.version }}</p>
          <p class="font-extrabold">{{ fresh.title }}</p>
        </div>
        <Button variant="outline" size="sm" :aria-expanded="showNew" @click="showNew = !showNew">{{ showNew ? 'Less' : 'What changed' }} <ChevronDown class="transition-transform" :class="showNew && 'rotate-180'" /></Button>
        <Button variant="ghost" size="sm" @click="seen">Got it</Button>
      </div>
      <template v-if="showNew">
        <ul class="grid gap-x-6 gap-y-1.5 text-sm md:grid-cols-2">
          <li v-for="i in fresh.items" :key="i.what" class="flex gap-2">
            <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
            <span>{{ i.what }} <NuxtLink v-if="i.to" :to="i.to" class="font-semibold whitespace-nowrap text-primary">Have a look</NuxtLink></span>
          </li>
        </ul>
        <p v-if="fresh.note" class="rounded-xl bg-muted/60 px-3 py-2 text-sm text-muted-foreground">{{ fresh.note }}</p>
      </template>
    </Card>

    <!-- Finish setting up -->
    <Card v-if="!hideSetup && setup.length && setupDone < setup.length" class="mb-8 gap-3 px-5 py-5 sm:px-6">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <h2 class="text-lg font-extrabold">Finish setting up</h2>
          <p class="text-sm text-muted-foreground">{{ setupDone }} of {{ setup.length }} done. None of these are required: skip what you don't want.</p>
        </div>
        <Button variant="ghost" size="sm" @click="dismissSetup">Hide</Button>
      </div>
      <div class="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" :aria-valuenow="setupDone" aria-valuemin="0" :aria-valuemax="setup.length" aria-label="Setting up"><div class="h-full rounded-full bg-primary transition-all" :style="{ width: `${(setupDone / setup.length) * 100}%` }" /></div>
      <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <NuxtLink v-for="c in [...setupLeft, ...setup.filter((x) => x.state === 'good')]" :key="c.key" :to="c.to ?? '/about'" class="flex items-start gap-3 rounded-2xl border bg-background/40 px-3.5 py-3 transition hover:border-primary" :class="c.state === 'good' && 'opacity-70'">
          <component :is="c.state === 'good' ? CircleCheck : Circle" class="mt-0.5 size-5 shrink-0" :class="c.state === 'good' ? 'text-good' : c.state === 'bad' ? 'text-warn-text' : 'text-muted-foreground'" />
          <span class="min-w-0"><span class="block text-sm font-bold">{{ c.label }}</span><span class="block text-xs text-muted-foreground">{{ c.detail }}</span></span>
        </NuxtLink>
      </div>
    </Card>

    <!-- What it can do -->
    <section class="mt-10">
      <h2 class="text-2xl font-extrabold tracking-tight">What your robot can do</h2>
      <p class="mt-1 max-w-2xl text-muted-foreground">Besides sitting on the desk and looking cute. The full list of things to say is on <NuxtLink to="/commands" class="font-semibold text-primary">Things to say</NuxtLink>.</p>
      <div class="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <NuxtLink v-for="a in abilities" :key="a.title" :to="a.to" class="group rounded-2xl">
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
