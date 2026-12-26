<script setup lang="ts">
import { AlarmClock, Bell, BellOff, Brain, CalendarDays, CalendarHeart, Check, ListChecks, LoaderCircle, MessageCircle, Plus, Repeat, Send, ShoppingBasket, Target, Timer, Trash2, X } from '@lucide/vue'
import type { TodayEvent, TodayReminder, TodayRobot } from '~/composables/useToday'
import { nextWords } from '~/lib/facts'
import { ago } from '~/lib/time'

const { today, refresh } = useToday()
const { settings } = useSettings()
usePoll(refresh, 4000)

// A clock that ticks, for the countdowns.
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
onMounted(() => (ticker = setInterval(() => (now.value = Date.now()), 500)))
onBeforeUnmount(() => clearInterval(ticker))

const zone = computed(() => today.value?.timeZone)
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: zone.value }).toLowerCase()
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: zone.value })
function dayName(iso: string): string {
  const d = new Date(iso)
  const key = dayKey(d)
  if (key === dayKey(new Date())) return 'Today'
  if (key === dayKey(new Date(Date.now() + 86400_000))) return 'Tomorrow'
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short', timeZone: zone.value })
}
const whenText = (r: TodayReminder) => {
  const day = dayName(r.dueAt)
  return `${day === 'Today' ? '' : `${day}, `}${time(r.dueAt)}`
}
const repeatText: Record<string, string> = { daily: 'every day', weekdays: 'weekdays', weekends: 'weekends', weekly: 'every week' }
function left(iso: string): string {
  const s = Math.max(0, Math.round((Date.parse(iso) - now.value) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`
}
const share = (r: TodayReminder) => (r.seconds ? Math.min(1, Math.max(0, (Date.parse(r.dueAt) - now.value) / 1000 / r.seconds)) : 0)

const timers = computed(() => today.value?.reminders.filter((r) => r.kind === 'timer') ?? [])
const reminders = computed(() => today.value?.reminders.filter((r) => r.kind === 'reminder') ?? [])
const alarms = computed(() => today.value?.reminders.filter((r) => r.kind === 'alarm') ?? [])
const robots = computed(() => today.value?.robots ?? [])
const robotName = (id: string | null) => (id ? robots.value.find((r) => r.id === id)?.name : null)
const { robotId, pick } = useCurrentRobot()

// --- say it ---------------------------------------------------------------------------------------
const said = ref('')
const talking = ref(false)
const answer = ref<{ heard: string; say: string; silent?: boolean; pretend?: boolean } | null>(null)
const ideas = ['Remind me to call mum at 3pm', 'Set a pasta timer for 10 minutes', 'Add milk and eggs to the shopping list', 'What\'s on tomorrow?', 'Do not disturb for an hour', 'Wake me up at 7']
async function say(text = said.value) {
  text = text.trim()
  if (!text || talking.value) return
  talking.value = true
  said.value = ''
  const robot = robots.value.find((r) => r.id === robotId.value)
  const r = robot
    ? await api<{ say: string; silent?: boolean }>(`/api/robots/${robot.id}/tell`, { method: 'POST', body: { text } })
    : await api<{ say: string }>('/api/ai/test', { method: 'POST', body: { message: text } })
  if (r) answer.value = { heard: text, say: r.say, silent: (r as { silent?: boolean }).silent ?? false, pretend: !robot }
  talking.value = false
  refresh()
}

// --- timers, reminders, alarms ----------------------------------------------------------------------
const timerName = ref('')
async function startTimer(minutes: number) {
  const r = await api('/api/reminders', { method: 'POST', body: { kind: 'timer', text: timerName.value, seconds: minutes * 60, robotId: robotId.value || null } })
  if (r) timerName.value = ''
  refresh()
}
const newReminder = ref('')
const newAlarm = ref('')
async function add(kind: 'reminder' | 'alarm') {
  const box = kind === 'alarm' ? newAlarm : newReminder
  if (!box.value.trim()) return
  const r = await api('/api/reminders', { method: 'POST', body: { kind, say: kind === 'alarm' && !/\b(at|in|every|tomorrow)\b/i.test(box.value) ? `at ${box.value}` : box.value, robotId: null } })
  if (r) box.value = ''
  refresh()
}
async function cancel(id: number) {
  await api(`/api/reminders/${id}`, { method: 'DELETE' })
  refresh()
}
async function snooze(id: number) {
  await api(`/api/reminders/${id}`, { method: 'PATCH', body: { snoozeMinutes: settings.value?.day.snoozeMinutes ?? 10 } })
  refresh()
}
const changing = ref<TodayReminder | null>(null)
// What it brings up from its memory: the same facts, with the same switch, as on the Memory page.
const dates = computed(() => (today.value?.dates ?? []).slice(0, 5))
async function remindOf(id: number, remind: boolean) {
  await api(`/api/memories/${id}`, { method: 'PUT', body: { remind } })
  refresh()
}
async function focus(action: 'start' | 'stop' | 'pause' | 'resume' | 'skip', rounds?: 'set') {
  if (!robotId.value) return
  await api(`/api/robots/${robotId.value}/focus`, { method: 'POST', body: { action, rounds } })
  refresh()
}
/** "focusing, round 2 of 4, 12:40 left", "on a break", "paused". */
function focusWords(f: NonNullable<TodayRobot['focus']>): string {
  const round = (f.rounds ?? 1) > 1 ? `, round ${f.round ?? 1} of ${f.rounds}` : ''
  if (f.pausedLeft !== undefined) return `paused${round}, ${Math.ceil(f.pausedLeft / 60)} min to go`
  return `${f.phase === 'focus' ? 'focusing' : 'on a break'}${round}, ${left(f.endsAt)} left`
}
const myFocus = computed(() => robots.value.find((r) => r.id === robotId.value)?.focus ?? null)
const focusing = computed(() => robots.value.filter((r) => r.focus))

// --- calendar -------------------------------------------------------------------------------------------
const days = computed(() => {
  const out: { name: string; events: TodayEvent[] }[] = []
  for (const e of (today.value?.events ?? []).filter((x) => Date.parse(x.end) > now.value - 60_000).slice(0, 14)) {
    const name = dayName(e.start)
    const last = out[out.length - 1]
    if (last?.name === name) last.events.push(e)
    else out.push({ name, events: [e] })
  }
  return out
})
const newEvent = ref('')
async function addEvent() {
  if (!newEvent.value.trim()) return
  const r = await api<{ caldav: string }>('/api/calendar/events', { method: 'POST', body: { say: newEvent.value } })
  if (r) {
    newEvent.value = ''
    if (r.caldav !== 'off' && r.caldav !== 'ok') useToast().bad(`Saved in the robot's own calendar, but not in your CalDAV calendar: ${r.caldav}.`)
  }
  refresh()
}
async function removeEvent(id: number) {
  await api(`/api/calendar/events/${id}`, { method: 'DELETE' })
  refresh()
}

// --- lists and notes ----------------------------------------------------------------------------------------
const list = ref<'shopping' | 'todo'>('shopping')
const items = computed(() => today.value?.lists[list.value] ?? [])
const newItem = ref('')
async function addItem() {
  if (!newItem.value.trim()) return
  const r = await api(`/api/lists/${list.value}`, { method: 'POST', body: { text: newItem.value } })
  if (r) newItem.value = ''
  refresh()
}
async function tick(id: number, done: boolean) {
  await api(`/api/lists/items/${id}`, { method: 'PATCH', body: { done } })
  refresh()
}
async function clearDone() {
  await api(`/api/lists/${list.value}?done=1`, { method: 'DELETE' })
  refresh()
}
const newNote = ref('')
async function addNote() {
  if (!newNote.value.trim()) return
  const r = await api('/api/memories', { method: 'POST', body: { text: newNote.value } })
  if (r) newNote.value = ''
  refresh()
}
async function removeNote(id: number) {
  await api(`/api/memories/${id}`, { method: 'DELETE' })
  refresh()
}

const deliveryLabel: Record<string, { text: string; tone: 'good' | 'neutral' | 'warn' | 'brand' }> = {
  speak: { text: 'said', tone: 'good' },
  soft: { text: 'said softly', tone: 'good' },
  visual: { text: 'shown', tone: 'brand' },
  hold: { text: 'held', tone: 'warn' },
  missed: { text: 'robot was off', tone: 'warn' },
}
const kindIcon: Record<string, unknown> = { timer: Timer, alarm: AlarmClock, reminder: Bell, calendar: CalendarDays }
</script>

<template>
  <div>
    <PageHeader eyebrow="Everyday" title="Today" subtitle="What your robot is keeping track of: timers, reminders, your calendar, lists and the things you asked it to remember." />

    <!-- Say it -->
    <Card class="mb-6 gap-4 px-6">
      <div class="flex items-center gap-3">
        <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><MessageCircle class="size-5" /></span>
        <div class="min-w-0 flex-1">
          <h2 class="text-lg font-extrabold">Tell it something</h2>
          <p class="text-sm text-muted-foreground">Type it the way you would say it. {{ robots.length ? 'Your robot answers out loud and does it for real.' : 'With no robot paired yet, the answer just shows here.' }}</p>
        </div>
        <Select v-if="robots.length > 1" :model-value="robotId" class="w-40" aria-label="Which robot" @update:model-value="pick(String($event))">
          <option v-for="r in robots" :key="r.id" :value="r.id">{{ r.name }}{{ r.online ? '' : ' (off)' }}</option>
        </Select>
      </div>
      <form class="flex gap-2" @submit.prevent="say()">
        <Input v-model="said" placeholder="Remind me to water the plants at six" aria-label="Say something to your robot" class="h-11 flex-1" />
        <Button type="submit" class="h-11 rounded-xl" :disabled="talking || !said.trim()"><LoaderCircle v-if="talking" class="animate-spin" /><Send v-else /> Say</Button>
      </form>
      <div class="flex flex-wrap gap-2">
        <button v-for="idea in ideas" :key="idea" type="button" class="rounded-full border bg-background/40 px-3 py-2 text-xs font-medium text-muted-foreground sm:py-1 transition-colors hover:border-primary/50 hover:text-foreground" @click="say(idea)">{{ idea }}</button>
      </div>
      <div v-if="answer" class="rounded-2xl bg-muted/60 px-4 py-3 text-sm" aria-live="polite">
        <p class="text-muted-foreground">“{{ answer.heard }}”</p>
        <p class="mt-1 font-semibold">{{ answer.say }}</p>
        <p v-if="answer.silent" class="mt-1 text-xs text-muted-foreground">It is muted, so it showed this on its chest instead of saying it.</p>
        <p v-else-if="answer.pretend" class="mt-1 text-xs text-muted-foreground">No robot is paired, so nothing was said out loud. Reminders and lists were still saved.</p>
      </div>
    </Card>

    <div class="grid gap-6 lg:grid-cols-2">
      <!-- Timers -->
      <Card class="gap-4 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Timer class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Timers</h2>
            <p class="text-sm text-muted-foreground">As many as you like, each with a name. The minutes left show on the chest.</p>
          </div>
        </div>
        <ul v-if="timers.length" class="space-y-2">
          <li v-for="t in timers" :key="t.id" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2.5">
            <span class="relative flex size-11 shrink-0 items-center justify-center">
              <svg viewBox="0 0 36 36" class="absolute inset-0 -rotate-90" aria-hidden="true">
                <circle cx="18" cy="18" r="15.5" fill="none" class="stroke-muted" stroke-width="3" />
                <circle cx="18" cy="18" r="15.5" fill="none" class="stroke-primary" stroke-width="3" stroke-linecap="round" :stroke-dasharray="97.4" :stroke-dashoffset="97.4 * (1 - share(t))" />
              </svg>
              <Timer class="size-4 text-primary" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-bold capitalize">{{ t.text || 'Timer' }}</p>
              <p class="text-xs text-muted-foreground">{{ robotName(t.robotId) ?? 'Every robot' }} · rings at {{ time(t.dueAt) }}</p>
            </div>
            <span class="font-mono text-lg font-bold tabular-nums">{{ left(t.dueAt) }}</span>
            <Button variant="ghost" size="icon-sm" :aria-label="`Cancel the ${t.text || ''} timer`" @click="cancel(t.id)"><X /></Button>
          </li>
        </ul>
        <p v-else class="rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">No timer running. Say “set a pasta timer for ten minutes”, or start one here.</p>
        <div class="flex flex-wrap items-center gap-2">
          <Input v-model="timerName" placeholder="Name (optional)" aria-label="Timer name" class="w-40" />
          <Button v-for="m in [1, 5, 10, 15, 25]" :key="m" variant="outline" size="sm" class="rounded-full" @click="startTimer(m)">{{ m }} min</Button>
        </div>
        <div class="flex flex-wrap items-center gap-3 rounded-2xl bg-muted/50 px-4 py-3">
          <Target class="size-5 shrink-0 text-primary" />
          <div class="min-w-48 flex-1">
            <p class="text-sm font-bold">Focus session</p>
            <p v-if="focusing.length" class="text-xs text-muted-foreground">
              <span v-for="r in focusing" :key="r.id">{{ r.name }}: {{ focusWords(r.focus!) }}. </span>
            </p>
            <p v-else class="text-xs text-muted-foreground">{{ settings?.day.focusMinutes ?? 25 }} minutes of do not disturb with a countdown, then a {{ settings?.day.breakMinutes ?? 5 }} minute break. A pomodoro is {{ settings?.day.focusRounds ?? 4 }} of those in a row.</p>
          </div>
          <template v-if="myFocus">
            <Button v-if="myFocus.pausedLeft !== undefined" size="sm" class="rounded-full" @click="focus('resume')">Carry on</Button>
            <Button v-else-if="myFocus.phase === 'break'" variant="outline" size="sm" class="rounded-full" @click="focus('skip')">Skip the break</Button>
            <Button v-else variant="outline" size="sm" class="rounded-full" @click="focus('pause')">Pause</Button>
            <Button variant="outline" size="sm" class="rounded-full" @click="focus('stop')">Stop</Button>
          </template>
          <template v-else>
            <Button size="sm" class="rounded-full" :disabled="!robotId" @click="focus('start')">Start</Button>
            <Button v-if="(settings?.day.focusRounds ?? 4) > 1" variant="outline" size="sm" class="rounded-full" :disabled="!robotId" @click="focus('start', 'set')">Pomodoro × {{ settings?.day.focusRounds ?? 4 }}</Button>
          </template>
        </div>
      </Card>

      <!-- Reminders and alarms -->
      <Card class="gap-4 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Bell class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Reminders and alarms</h2>
            <p class="text-sm text-muted-foreground">Kept on your own server. Nothing leaves the house.</p>
          </div>
        </div>
        <ul v-if="reminders.length || alarms.length" class="space-y-2">
          <li v-for="r in [...alarms, ...reminders]" :key="r.id" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2.5">
            <component :is="r.kind === 'alarm' ? AlarmClock : Bell" class="size-5 shrink-0 text-primary" />
            <button type="button" class="group min-w-0 flex-1 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" :aria-label="`Change ${r.text || r.kind}, ${whenText(r)}`" @click="changing = r">
              <span class="block truncate text-sm font-bold group-hover:text-primary">{{ r.text || (r.kind === 'alarm' ? 'Alarm' : 'Reminder') }}</span>
              <span class="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span>{{ whenText(r) }}</span>
                <span v-if="r.repeat" class="inline-flex items-center gap-1"><Repeat class="size-3" />{{ repeatText[r.repeat] }}</span>
                <span v-if="r.source === 'ai'">set by the AI</span>
              </span>
            </button>
            <Button variant="ghost" size="sm" class="rounded-full text-xs" @click="snooze(r.id)">+{{ settings?.day.snoozeMinutes ?? 10 }} min</Button>
            <Button variant="ghost" size="icon-sm" :aria-label="`Delete ${r.text || r.kind}`" @click="cancel(r.id)"><Trash2 /></Button>
          </li>
        </ul>
        <p v-else class="rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">Nothing coming up. Try “remind me every weekday at nine to stand up”.</p>
        <form class="flex gap-2" @submit.prevent="add('reminder')">
          <Input v-model="newReminder" placeholder="Call the dentist tomorrow at 10" aria-label="New reminder" class="flex-1" />
          <Button type="submit" variant="outline" :disabled="!newReminder.trim()"><Plus /> Reminder</Button>
        </form>
        <form class="flex gap-2" @submit.prevent="add('alarm')">
          <Input v-model="newAlarm" placeholder="7:15 every weekday" aria-label="New alarm" class="flex-1" />
          <Button type="submit" variant="outline" :disabled="!newAlarm.trim()"><Plus /> Alarm</Button>
        </form>
        <div v-if="dates.length" class="space-y-2 border-t pt-4">
          <div class="flex items-center justify-between gap-3">
            <h3 class="text-sm font-bold">From your memories</h3>
            <Button variant="ghost" size="sm" as-child><NuxtLink to="/memory?show=soon">All dates</NuxtLink></Button>
          </div>
          <ul class="space-y-2">
            <li v-for="d in dates" :key="d.id" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2.5">
              <CalendarHeart class="size-5 shrink-0" :class="d.remind ? 'text-primary' : 'text-muted-foreground'" />
              <NuxtLink :to="`/memory?fact=${d.id}`" class="group min-w-0 flex-1">
                <span class="block truncate text-sm font-bold group-hover:text-primary">{{ d.text }}</span>
                <span class="block text-xs text-muted-foreground">{{ nextWords(d).replace(/^./, (c) => c.toUpperCase()) }}</span>
              </NuxtLink>
              <Switch :model-value="d.remind" :aria-label="`Remind me: ${d.text}`" @update:model-value="(v: boolean) => remindOf(d.id, v)" />
            </li>
          </ul>
        </div>
      </Card>

      <HabitsCard id="habits" />

      <!-- Calendar -->
      <Card class="gap-4 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><CalendarDays class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <h2 class="text-lg font-extrabold">Coming up</h2>
            <p class="text-sm text-muted-foreground">Your calendars and the robot's own, together.</p>
          </div>
          <Button variant="ghost" size="sm" as-child><NuxtLink to="/integrations">Calendars</NuxtLink></Button>
        </div>
        <div v-if="days.length" class="max-h-80 space-y-3 overflow-y-auto">
          <div v-for="d in days" :key="d.name">
            <p class="mb-1 text-xs font-bold tracking-wide text-muted-foreground uppercase">{{ d.name }}</p>
            <ul class="space-y-1.5">
              <li v-for="e in d.events" :key="e.start + e.title" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2">
                <span class="w-[4.5rem] shrink-0 text-sm font-bold tabular-nums">{{ e.allDay ? 'all day' : time(e.start) }}</span>
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-semibold">{{ e.title }}</p>
                  <p class="truncate text-xs text-muted-foreground">{{ e.calendar }}{{ e.location ? ` · ${e.location}` : '' }}</p>
                </div>
                <Button v-if="e.localId" variant="ghost" size="icon-sm" :aria-label="`Delete ${e.title}`" @click="removeEvent(e.localId)"><Trash2 /></Button>
              </li>
            </ul>
          </div>
        </div>
        <p v-else class="rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">Nothing in the calendar. Add a calendar feed on Weather &amp; calendar, or put something in the robot's own calendar here.</p>
        <form class="flex gap-2" @submit.prevent="addEvent">
          <Input v-model="newEvent" placeholder="Lunch with Sam on Friday at 1pm" aria-label="New calendar event" class="flex-1" />
          <Button type="submit" variant="outline" :disabled="!newEvent.trim()"><Plus /> Event</Button>
        </form>
      </Card>

      <!-- Lists -->
      <Card class="gap-4 px-6">
        <div class="flex flex-wrap items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><component :is="list === 'shopping' ? ShoppingBasket : ListChecks" class="size-5" /></span>
          <div class="min-w-48 flex-1">
            <h2 class="text-lg font-extrabold">Lists</h2>
            <p class="text-sm text-muted-foreground">“Add milk to the shopping list.” “What's on my to-do list?”</p>
          </div>
          <Segmented v-model="list" size="sm" :options="[{ value: 'shopping', label: `Shopping (${today?.lists.shopping.filter((i) => !i.done).length ?? 0})` }, { value: 'todo', label: `To do (${today?.lists.todo.filter((i) => !i.done).length ?? 0})` }]" />
        </div>
        <ul v-if="items.length" class="max-h-72 space-y-1.5 overflow-y-auto">
          <li v-for="i in items" :key="i.id" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2">
            <button
              type="button"
              class="relative flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors after:absolute after:-inset-2.5"
              :class="i.done ? 'border-primary bg-primary text-primary-foreground' : 'border-input hover:border-primary'"
              role="checkbox"
              :aria-checked="i.done"
              :aria-label="i.text"
              @click="tick(i.id, !i.done)"
            >
              <Check v-if="i.done" class="size-3.5" />
            </button>
            <span class="min-w-0 flex-1 truncate text-sm font-medium" :class="i.done && 'text-muted-foreground line-through'">{{ i.text }}</span>
          </li>
        </ul>
        <p v-else class="rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">This list is empty.</p>
        <form class="flex gap-2" @submit.prevent="addItem">
          <Input v-model="newItem" :placeholder="list === 'shopping' ? 'Milk, eggs and bread' : 'Renew the car licence'" aria-label="New list item" class="flex-1" />
          <Button type="submit" variant="outline" :disabled="!newItem.trim()"><Plus /> Add</Button>
          <Button v-if="items.some((i) => i.done)" type="button" variant="ghost" @click="clearDone">Clear ticked</Button>
        </form>
      </Card>

      <!-- Notes -->
      <Card class="gap-4 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Brain class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Things it remembers</h2>
            <p class="text-sm text-muted-foreground">“Remember that the spare key is in the blue pot.” The AI knows these when you chat.</p>
          </div>
        </div>
        <ul v-if="today?.memories.length" class="max-h-64 space-y-1.5 overflow-y-auto">
          <li v-for="m in today.memories" :key="m.id" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2">
            <span class="min-w-0 flex-1 text-sm">{{ m.text }}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Forget this" @click="removeNote(m.id)"><Trash2 /></Button>
          </li>
        </ul>
        <p v-else class="rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">Nothing yet.</p>
        <form class="flex gap-2" @submit.prevent="addNote">
          <Input v-model="newNote" placeholder="My sister's birthday is the fourth of May" aria-label="Something to remember" class="flex-1" />
          <Button type="submit" variant="outline" :disabled="!newNote.trim()"><Plus /> Remember</Button>
        </form>
      </Card>

      <!-- What it told you -->
      <Card class="gap-4 px-6">
        <div class="flex flex-wrap items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><BellOff class="size-5" /></span>
          <div class="min-w-48 flex-1">
            <h2 class="text-lg font-extrabold">What it told you</h2>
            <p class="text-sm text-muted-foreground">Everything it brought up by itself, and how. Ask “what did I miss?” to hear what was held back.</p>
          </div>
          <Button variant="ghost" size="sm" as-child><NuxtLink to="/sound">Alert settings</NuxtLink></Button>
        </div>
        <ul v-if="today?.notifications.length" class="max-h-72 space-y-1.5 overflow-y-auto">
          <li v-for="n in today.notifications" :key="n.id" class="flex items-start gap-3 rounded-xl border bg-background/40 px-3 py-2">
            <component :is="kindIcon[n.kind] ?? Bell" class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div class="min-w-0 flex-1">
              <p class="text-sm">{{ n.text }}</p>
              <p class="text-xs text-muted-foreground">{{ ago(n.createdAt) }}{{ robotName(n.robotId) ? ` · ${robotName(n.robotId)}` : '' }}</p>
            </div>
            <Badge :tone="deliveryLabel[n.delivery]?.tone ?? 'neutral'">{{ deliveryLabel[n.delivery]?.text ?? n.delivery }}{{ (n.delivery === 'hold' || n.delivery === 'missed') && n.deliveredAt ? ', told later' : '' }}</Badge>
          </li>
        </ul>
        <p v-else class="rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">It hasn't had anything to tell you yet.</p>
      </Card>
    </div>

    <ReminderDialog :reminder="changing" :time-zone="zone" @close="changing = null" @changed="refresh" @remove="cancel" />
  </div>
</template>
