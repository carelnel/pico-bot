<script setup lang="ts">
import { clone } from '~/lib/utils'
import { CalendarDays, CalendarPlus, CloudSun, Copy, Droplets, LoaderCircle, LocateFixed, MapPin, Plus, RefreshCw, Search, Send, Sunrise, Trash2, Webhook, Wind } from '@lucide/vue'
import type { Settings } from '~~/shared/settings'
import type { HouseSettings } from '~~/shared/robotSettings'
import { sharedOnly } from '~~/shared/robotSettings'
import { hookEvents } from '~~/shared/settings'
import { calendarServices } from '~~/shared/caldav'
import type { FoundCalendar } from '~~/shared/caldav'
import { weatherEmoji } from '~~/shared/weather'

const { settings, save } = useSettings()
// Telling another system what happens here.
const hooks = ref<Settings['hooks'] | null>(null)
watch(settings, (v) => v && !hooks.value && (hooks.value = clone(v.hooks)), { immediate: true })
const hooksChanged = computed(() => settings.value && hooks.value && JSON.stringify(settings.value.hooks) !== JSON.stringify(hooks.value))
const testingHook = ref(false)
const hookResult = ref<{ ok: boolean; status: string } | null>(null)
async function testHook() {
  if (!hooks.value) return
  testingHook.value = true
  if (hooksChanged.value) await save('hooks', hooks.value, true)
  hookResult.value = (await api<{ ok: boolean; status: string }>('/api/hooks/test', { method: 'POST' })) ?? null
  testingHook.value = false
}
const weather = ref<Settings['weather'] | null>(null)
const calendar = ref<Settings['calendar'] | null>(null)
const plans = ref<HouseSettings['day'] | null>(null)
const secretsSet = computed(() => settings.value?.secretsSet ?? {})
const dayChanged = computed(() => settings.value && plans.value && (JSON.stringify({ ...sharedOnly('day', settings.value.day), caldavPassword: '' }) !== JSON.stringify({ ...plans.value, caldavPassword: '' }) || !!plans.value.caldavPassword))
async function saveDay() {
  if (!plans.value) return false
  const ok = await save('day', plans.value)
  if (ok) plans.value.caldavPassword = ''
  return Boolean(ok)
}
// The weather and calendar cards save as you change them; the rest waits for Save.
async function saveRest() {
  let ok = true
  if (dayChanged.value) ok = await saveDay()
  if (ok && hooksChanged.value && hooks.value) ok = Boolean(await save('hooks', hooks.value))
  return ok
}
function undoRest() {
  if (!settings.value) return
  plans.value = clone(sharedOnly('day', settings.value.day))
  hooks.value = clone(settings.value.hooks)
}
const feedUrl = computed(() => (import.meta.client ? `${location.origin}/api/calendar/feed.ics` : '/api/calendar/feed.ics'))
async function copyFeed() {
  try {
    await navigator.clipboard.writeText(feedUrl.value)
    useToast().good('Link copied. Add it to your calendar app as a subscription.')
  } catch {
    useToast().show(feedUrl.value)
  }
}
const notifyUrl = computed(() => (import.meta.client ? `${location.origin}/api/notify` : '/api/notify'))
const notifySamples = computed(() => [
  { title: 'From a terminal or a script', code: `curl -X POST ${notifyUrl.value} \\\n  -H 'content-type: application/json' \\\n  -d '{"text": "The washing machine is done.", "title": "Washing", "chest": "check"}'` },
  { title: 'Home Assistant (configuration.yaml)', code: `rest_command:\n  robot_say:\n    url: ${notifyUrl.value}\n    method: POST\n    content_type: application/json\n    payload: '{"text": "{{ text }}", "expression": "surprised"}'` },
  { title: 'Anything that can only open a link', code: `${notifyUrl.value}?text=Someone+is+at+the+door` },
])
async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    useToast().good(done)
  } catch {
    useToast().show(text)
  }
}
const sendingNote = ref(false)
async function tryNotify() {
  sendingNote.value = true
  const r = await api<{ delivered: string[] }>('/api/notify', { method: 'POST', body: { text: 'Hello from another system. This is a test message.', title: 'Test' } })
  sendingNote.value = false
  if (!r) return
  const how = r.delivered[0]
  useToast()[how && how !== 'drop' ? 'good' : 'show'](!how ? 'No robot is paired yet.' : how === 'speak' ? 'Sent. Your robot is saying it.' : how === 'soft' ? 'Sent, softly.' : how === 'visual' ? 'Sent. It shows on its chest without a sound.' : how === 'hold' ? 'Kept for later: the robot is off or on do not disturb.' : 'Not sent: messages from other systems are switched off.')
}
const testing = ref(false)
// The calendars behind a sign-in, to pick from.
const service = ref<(typeof calendarServices)[number]['key']>('other')
let serviceKnown = false
watch(plans, (p) => {
  if (!p || serviceKnown) return
  serviceKnown = true
  service.value = calendarServices.find((c) => c.url && p.caldavUrl.includes(c.url.replace('https://caldav.', '')))?.key ?? (p.caldavUrl ? 'other' : 'icloud')
})
const itsService = computed(() => calendarServices.find((c) => c.key === service.value)!)
const serverAddress = ref('')
const calendars = ref<FoundCalendar[] | null>(null)
const finding = ref(false)
watch(service, () => (calendars.value = null))
async function findCalendars() {
  if (!plans.value) return
  finding.value = true
  calendars.value = (await api<FoundCalendar[]>('/api/calendar/caldav-find', { method: 'POST', body: { url: itsService.value.url || serverAddress.value || plans.value.caldavUrl, user: plans.value.caldavUser, ...(plans.value.caldavPassword ? { password: plans.value.caldavPassword } : {}) } })) ?? null
  finding.value = false
}
async function pickCalendar(c: FoundCalendar) {
  if (!plans.value) return
  plans.value.caldavUrl = c.url
  if (await saveDay()) calendars.value = null
}
async function testCaldav() {
  if (dayChanged.value && !(await saveDay())) return
  testing.value = true
  const r = await api<{ ok: boolean; message: string }>('/api/calendar/caldav-test', { method: 'POST' })
  testing.value = false
  if (r) useToast()[r.ok ? 'good' : 'bad'](r.message)
}
watch(
  settings,
  (s) => {
    if (s && !weather.value) {
      weather.value = clone(s.weather)
      calendar.value = clone(s.calendar)
      plans.value = clone(sharedOnly('day', s.day))
    }
  },
  { immediate: true },
)

interface Report {
  place: string
  units: 'metric' | 'imperial'
  current: { temperature: number; feelsLike: number; humidity: number; wind: number; text: string; icon: string }
  days: { date: string; min: number; max: number; rainChance: number; text: string; icon: string }[]
}
const report = ref<Report | null>(null)
const shared = useWeather()
async function loadWeather() {
  report.value = await $fetch<Report | null>('/api/weather').catch(() => null)
  shared.reload()
}
onMounted(loadWeather)

const query = ref('')
const places = ref<{ label: string; latitude: number; longitude: number }[]>([])
async function search() {
  places.value = (await api<typeof places.value>(`/api/weather/places?q=${encodeURIComponent(query.value)}`)) ?? []
  if (!places.value.length) useToast().show('No place found by that name.')
}
async function pick(p: { label: string; latitude: number; longitude: number }) {
  if (!weather.value) return
  Object.assign(weather.value, { place: p.label, latitude: p.latitude, longitude: p.longitude, enabled: true })
  places.value = []
  query.value = ''
  await save('weather', weather.value)
  loadWeather()
}
// Where this phone or computer is. A browser only tells a page that is secure (https).
const { here, origin: secureOrigin, canOpen, opening, open: openSecure } = useSecureAddress()
const canLocate = ref(false)
onMounted(() => (canLocate.value = window.isSecureContext && 'geolocation' in navigator))
const locating = ref(false)
function whereAmI() {
  locating.value = true
  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      // Two decimals is about a kilometre: plenty for the weather.
      await pick({ label: 'your area', latitude: Math.round(coords.latitude * 100) / 100, longitude: Math.round(coords.longitude * 100) / 100 })
      locating.value = false
    },
    (error) => {
      locating.value = false
      useToast().bad(error.code === error.PERMISSION_DENIED ? 'The browser wasn\'t allowed to say where you are. Allow it for this page, or search for your town.' : 'The browser couldn\'t work out where you are. Search for your town instead.')
    },
    { timeout: 15_000, maximumAge: 3600_000 },
  )
}
async function saveWeather() {
  if (weather.value && (await save('weather', weather.value))) loadWeather()
}

interface Event { calendar: string; title: string; start: string; end: string; allDay: boolean; location?: string }
const events = ref<{ events: Event[]; errors: string[] } | null>(null)
async function loadEvents(refresh = false) {
  events.value = await $fetch<typeof events.value>(`/api/calendar${refresh ? '?refresh=1' : ''}`).catch(() => null)
}
onMounted(loadEvents)
const feed = reactive({ name: '', url: '' })
async function addFeed() {
  if (!calendar.value || !feed.url) return
  calendar.value.feeds.push({ name: feed.name || 'Calendar', url: feed.url.trim() })
  calendar.value.enabled = true
  if (await save('calendar', calendar.value)) {
    feed.name = ''
    feed.url = ''
    loadEvents(true)
  } else calendar.value.feeds.pop()
}
async function removeFeed(i: number) {
  if (!calendar.value) return
  calendar.value.feeds.splice(i, 1)
  await save('calendar', calendar.value)
  loadEvents(true)
}
async function saveCalendar() {
  if (calendar.value && (await save('calendar', calendar.value))) loadEvents(true)
}
const deg = computed(() => (report.value?.units === 'imperial' ? '°F' : '°C'))
const icons: Record<string, string> = weatherEmoji
const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: 'short' })
const fmt = (e: Event) =>
  e.allDay ? new Date(e.start).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) : new Date(e.start).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div v-if="weather && calendar && plans">
    <PageHeader eyebrow="Connections" title="Weather & calendar" subtitle="Your robots can tell you what's coming: just ask &quot;what's the weather tomorrow?&quot; or &quot;what's on today?&quot;" />
    <SaveBar :changed="dayChanged || hooksChanged" :save="saveRest" :undo="undoRest" />

    <div class="grid gap-6 lg:grid-cols-2">
      <!-- Weather -->
      <Card class="gap-5 px-6">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><CloudSun class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">Weather</h2>
              <p class="text-sm text-muted-foreground">From Open-Meteo. Free, no account needed.</p>
            </div>
          </div>
          <Switch v-model="weather.enabled" aria-label="Weather" @update:model-value="saveWeather" />
        </div>

        <div v-if="report" class="hero-gradient rounded-2xl border p-5">
          <div class="flex items-center justify-between">
            <div>
              <p class="flex items-center gap-1 text-sm font-semibold text-muted-foreground"><MapPin class="size-4" /> {{ report.place }}</p>
              <p class="mt-1 text-5xl font-extrabold">{{ report.current.temperature }}{{ deg }}</p>
              <p class="font-semibold capitalize">{{ report.current.text }}</p>
              <p class="mt-1 flex gap-3 text-xs text-muted-foreground">
                <span>Feels like {{ report.current.feelsLike }}{{ deg }}</span>
                <span class="flex items-center gap-1"><Droplets class="size-3" />{{ report.current.humidity }}%</span>
                <span class="flex items-center gap-1"><Wind class="size-3" />{{ report.current.wind }} {{ report.units === 'metric' ? 'km/h' : 'mph' }}</span>
              </p>
            </div>
            <div class="rounded-xl bg-[#17181c] p-2"><ChestMatrix :animation="report.current.icon" :dot="9" /></div>
          </div>
          <div class="mt-4 grid grid-cols-4 gap-2">
            <div v-for="d in report.days" :key="d.date" class="rounded-xl bg-background/50 p-2 text-center text-xs">
              <p class="font-bold">{{ day(d.date) }}</p>
              <p class="text-xl">{{ icons[d.icon] }}</p>
              <p class="font-semibold">{{ d.max }}° <span class="text-muted-foreground">{{ d.min }}°</span></p>
              <p class="text-muted-foreground">{{ d.rainChance }}% rain</p>
            </div>
          </div>
          <NuxtLink to="/studio" class="mt-4 flex items-center justify-between gap-3 rounded-xl bg-background/50 px-3 py-2.5 text-sm transition-colors hover:bg-background/80">
            <span><span class="font-bold">Show it on your robots.</span> <span class="text-muted-foreground">Pick "Current weather" for the chest, or a weather face for while it rests.</span></span>
            <span class="shrink-0 font-semibold text-primary">Face & chest →</span>
          </NuxtLink>
        </div>

        <Field label="Your place" :hint="weather.place ? `Now: ${weather.place}` : 'Search for your town or suburb.'">
          <form class="flex gap-2" @submit.prevent="search">
            <Input v-model="query" placeholder="e.g. Stellenbosch" />
            <Button type="submit" variant="secondary" :disabled="query.trim().length < 2"><Search /> Find</Button>
          </form>
          <Button v-if="canLocate" type="button" variant="outline" size="sm" class="mt-2" :disabled="locating" @click="whereAmI"><LoaderCircle v-if="locating" class="animate-spin" /><LocateFixed v-else /> Use where I am</Button>
          <p v-else-if="!here.https && secureOrigin" class="mt-2 text-xs text-muted-foreground">Or <a :href="`${secureOrigin}/integrations`" class="font-semibold text-primary">open the portal's secure address</a> and let your browser say where you are.</p>
          <p v-else-if="canOpen" class="mt-2 text-xs text-muted-foreground">Your browser can also say where you are, but only on the portal's secure address. <button type="button" class="font-semibold text-primary hover:underline" :disabled="opening" @click="openSecure">Switch that on</button></p>
          <div v-if="places.length" class="mt-2 overflow-hidden rounded-xl border">
            <button v-for="p in places" :key="p.label + p.latitude" type="button" class="flex w-full items-center gap-2 border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-accent" @click="pick(p)">
              <MapPin class="size-4 text-primary" /> {{ p.label }}
            </button>
          </div>
        </Field>
        <Field label="Units">
          <Segmented v-model="weather.units" :options="[{ value: 'metric', label: '°C, km/h' }, { value: 'imperial', label: '°F, mph' }]" @update:model-value="saveWeather" />
        </Field>
      </Card>

      <!-- Calendar -->
      <Card class="gap-5 px-6">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><CalendarDays class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">Calendar</h2>
              <p class="text-sm text-muted-foreground">Read-only, through a private calendar link (iCal).</p>
            </div>
          </div>
          <Switch v-model="calendar.enabled" aria-label="Calendar" @update:model-value="saveCalendar" />
        </div>

        <div class="space-y-2">
          <div v-for="(f, i) in calendar.feeds" :key="i" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2">
            <CalendarDays class="size-4 text-primary" />
            <div class="min-w-0 flex-1">
              <p class="text-sm font-bold">{{ f.name }}</p>
              <p class="truncate text-xs text-muted-foreground">{{ f.url.replace(/\/[^/]{12,}(\/[^/]*)?$/, '/…') }}</p>
            </div>
            <button type="button" class="text-muted-foreground hover:text-destructive" aria-label="Remove calendar" @click="removeFeed(i)"><Trash2 class="size-4" /></button>
          </div>
        </div>
        <form class="space-y-2 rounded-2xl border border-dashed p-4" @submit.prevent="addFeed">
          <div class="grid gap-2 sm:grid-cols-[140px_1fr]">
            <Input v-model="feed.name" placeholder="Name, e.g. Work" />
            <Input v-model="feed.url" type="url" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" />
          </div>
          <Button type="submit" size="sm" :disabled="!feed.url"><Plus /> Add calendar</Button>
          <details class="text-xs text-muted-foreground">
            <summary class="cursor-pointer font-semibold">Where do I find this link?</summary>
            <ul class="mt-2 list-disc space-y-1 pl-5">
              <li><b>Google Calendar:</b> on a computer, Settings → your calendar → "Integrate calendar" → <i>Secret address in iCal format</i>.</li>
              <li><b>Outlook / Microsoft 365:</b> Settings → Calendar → Shared calendars → Publish a calendar → copy the <i>ICS</i> link.</li>
              <li><b>iCloud:</b> share the calendar as a <i>Public Calendar</i> and copy the webcal:// link.</li>
              <li>Keep these links private: anyone with one can read that calendar.</li>
            </ul>
          </details>
        </form>
        <Field :label="`Look ${calendar.lookAheadDays} day${calendar.lookAheadDays === 1 ? '' : 's'} ahead`">
          <input v-model.number="calendar.lookAheadDays" type="range" min="1" max="14" class="w-full" @change="saveCalendar" />
        </Field>

        <div>
          <div class="mb-2 flex items-center justify-between">
            <p class="text-sm font-bold">Coming up</p>
            <Button variant="ghost" size="sm" @click="loadEvents(true)"><RefreshCw /> Refresh</Button>
          </div>
          <p v-for="e in events?.errors ?? []" :key="e" class="mb-2 rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">Couldn't read {{ e }}</p>
          <p v-if="!events?.events.length" class="rounded-xl bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">Nothing coming up{{ calendar.feeds.length ? '' : ' (add a calendar above)' }}.</p>
          <div v-else class="max-h-72 space-y-1.5 overflow-y-auto">
            <div v-for="(e, i) in events.events.slice(0, 30)" :key="i" class="flex gap-3 rounded-xl bg-background/40 px-3 py-2 text-sm">
              <span class="w-32 shrink-0 text-xs font-semibold text-muted-foreground">{{ fmt(e) }}</span>
              <span class="min-w-0 flex-1 truncate font-semibold">{{ e.title }}</span>
              <Badge>{{ e.calendar }}</Badge>
            </div>
          </div>
        </div>
      </Card>

      <!-- The day ahead -->
      <Card class="gap-5 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Sunrise class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <h2 class="text-lg font-extrabold">What it does with them</h2>
            <p class="text-sm text-muted-foreground">So you don't have to ask. How loudly each of these arrives is set on Sound &amp; alerts.</p>
          </div>
        </div>
        <Field label="Morning briefing" hint="Your day in a few sentences, made of the parts below. You can also just say “good morning”." for="briefing">
          <Select id="briefing" v-model="plans.briefing">
            <option value="off">Only when I ask</option>
            <option value="hello">With my first hello of the morning</option>
            <option value="time">At a set time</option>
          </Select>
        </Field>
        <Field v-if="plans.briefing === 'time'" label="At" for="briefing-time"><Input id="briefing-time" v-model="plans.briefingTime" type="time" class="w-32" /></Field>
        <BriefingEditor v-model="plans" />
        <Field label="Reminders follow you" hint="With a presence sensor: reminders and meetings go off on the robot that sees you. A timer also rings where you set it. Alarms stay where they are." inline><Switch v-model="plans.followMe" aria-label="Reminders follow you" /></Field>
        <Field label="Tell me when a meeting is about to start" inline><Switch v-model="plans.meetingAlerts" aria-label="Meeting alerts" /></Field>
        <Field v-if="plans.meetingAlerts" :label="plans.meetingLeadMinutes ? `${plans.meetingLeadMinutes} minutes before` : 'As it starts'">
          <input v-model.number="plans.meetingLeadMinutes" type="range" min="0" max="30" step="1" class="w-full" aria-label="Minutes before a meeting" />
        </Field>
        <Field label="Warn me when rain is on the way" hint="Its chest shows rain and it says so, once, before the first shower of the day." inline><Switch v-model="plans.rainAlerts" aria-label="Rain alerts" /></Field>
        <Field label="Tell me about very hot or freezing days" inline><Switch v-model="plans.temperatureAlerts" aria-label="Temperature alerts" /></Field>
        <Field label="Warn me about strong wind" :hint="`Once a day, when gusts of ${weather?.units === 'imperial' ? '38 mph' : '60 km/h'} or more are coming.`" inline><Switch v-model="plans.windAlerts" aria-label="Wind alerts" /></Field>
        <Field label="Warn me about strong sun" hint="Once a day, when the UV index gets high." inline><Switch v-model="plans.uvAlerts" aria-label="UV alerts" /></Field>
        <Field v-if="plans.uvAlerts" label="From a UV index of" for="uv-from">
          <Select id="uv-from" v-model="plans.uvFrom">
            <option :value="6">6 (high)</option>
            <option :value="8">8 (very high)</option>
            <option :value="11">11 (extreme)</option>
          </Select>
        </Field>
        <div class="grid gap-4 sm:grid-cols-2">
          <Field :label="`Focus session: ${plans.focusMinutes} min`"><input v-model.number="plans.focusMinutes" type="range" min="5" max="90" step="5" class="w-full" aria-label="Focus minutes" /></Field>
          <Field :label="`Break after it: ${plans.breakMinutes} min`"><input v-model.number="plans.breakMinutes" type="range" min="1" max="30" step="1" class="w-full" aria-label="Break minutes" /></Field>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <Field :label="`“Pomodoro”: ${plans.focusRounds} ${plans.focusRounds === 1 ? 'round' : 'rounds'}`" hint="How many sessions in a row, with a break after each."><input v-model.number="plans.focusRounds" type="range" min="1" max="8" step="1" class="w-full" aria-label="Rounds in a pomodoro" /></Field>
          <Field label="Suggests what to do with a break" hint="A stretch, water, a look out of the window." inline><Switch v-model="plans.breakIdeas" aria-label="Break ideas" /></Field>
        </div>
        <p class="text-xs text-muted-foreground">The weather also lives on the robot itself: pick the live weather for its chest or as its resting clock face on Face &amp; chest, and after a weather answer it shows the sky for a few seconds.</p>
      </Card>

      <!-- Its own calendar -->
      <Card class="gap-5 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><CalendarPlus class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <h2 class="text-lg font-extrabold">Adding to your calendar</h2>
            <p class="text-sm text-muted-foreground">“Put lunch with Sam in my calendar on Friday at one.” The feeds above are read-only, so new events need somewhere to go.</p>
          </div>
        </div>
        <Field label="New events go to" for="new-events">
          <Select id="new-events" v-model="plans.newEvents">
            <option value="local">The robot's own calendar</option>
            <option value="caldav">My CalDAV calendar (and the robot's own)</option>
          </Select>
        </Field>
        <div class="rounded-2xl bg-muted/50 p-4">
          <p class="text-sm font-bold">See the robot's calendar in your calendar app</p>
          <p class="mt-1 text-xs text-muted-foreground">Subscribe to this link in Google Calendar, Apple Calendar or Outlook. It has to be reachable from where that app runs.</p>
          <div class="mt-3 flex gap-2">
            <Input :model-value="feedUrl" readonly aria-label="Link to the robot's calendar" class="flex-1 font-mono text-xs" @focus="($event.target as HTMLInputElement).select()" />
            <Button variant="outline" @click="copyFeed"><Copy /> Copy</Button>
          </div>
        </div>
        <template v-if="plans.newEvents === 'caldav'">
          <Field label="Where is your calendar?">
            <Segmented v-model="service" :options="calendarServices.map((c) => ({ value: c.key, label: c.label }))" size="sm" />
          </Field>
          <Field v-if="service === 'other'" label="Address of the service" hint="Only the server is enough, e.g. cloud.example.com. It finds the rest." for="caldav-server">
            <Input id="caldav-server" v-model="serverAddress" :placeholder="plans.caldavUrl || 'cloud.example.com'" autocapitalize="off" autocomplete="off" spellcheck="false" />
          </Field>
          <div class="grid gap-4 sm:grid-cols-2">
            <Field label="User name" :hint="itsService.user" for="caldav-user"><Input id="caldav-user" v-model="plans.caldavUser" autocapitalize="off" autocomplete="off" /></Field>
            <Field label="App password" :hint="secretsSet['day.caldavPassword'] ? 'One is saved. Type a new one to replace it.' : itsService.password">
              <SecretInput v-model="plans.caldavPassword" :placeholder="secretsSet['day.caldavPassword'] ? '•••••••• (saved)' : ''" />
            </Field>
          </div>
          <div>
            <Button type="button" variant="secondary" :disabled="finding || !plans.caldavUser.trim() || (service === 'other' && !serverAddress.trim() && !plans.caldavUrl)" @click="findCalendars"><LoaderCircle v-if="finding" class="animate-spin" /><Search v-else /> Show my calendars</Button>
            <ul v-if="calendars?.length" class="mt-2 divide-y overflow-hidden rounded-xl border" aria-label="Your calendars">
              <li v-for="c in calendars" :key="c.url">
                <button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent disabled:opacity-60 disabled:hover:bg-transparent" :disabled="c.readOnly" :aria-pressed="plans.caldavUrl === c.url" @click="pickCalendar(c)">
                  <CalendarDays class="size-4 shrink-0 text-primary" /> <span class="min-w-0 flex-1 truncate font-semibold">{{ c.name }}</span>
                  <span class="shrink-0 text-xs text-muted-foreground">{{ c.readOnly ? 'only to look at' : plans.caldavUrl === c.url ? 'in use' : 'use this one' }}</span>
                </button>
              </li>
            </ul>
            <p v-else-if="calendars" class="mt-2 text-sm text-muted-foreground" role="status">You are signed in, but there is no calendar there that takes events.</p>
          </div>
          <details class="text-sm">
            <summary class="cursor-pointer text-xs font-semibold text-muted-foreground">{{ plans.caldavUrl ? 'The address it uses now' : 'Rather type the address of one calendar?' }}</summary>
            <Input id="caldav-url" v-model="plans.caldavUrl" class="mt-2" placeholder="https://cloud.example.com/remote.php/dav/calendars/me/personal/" aria-label="Calendar address" />
          </details>
          <div class="flex items-center gap-3">
            <Button variant="outline" :disabled="testing || !plans.caldavUrl" @click="testCaldav"><LoaderCircle v-if="testing" class="animate-spin" /> Test the connection</Button>
            <p class="text-xs text-muted-foreground">Google Calendar has no CalDAV with app passwords; use the robot's own calendar and the link above for it.</p>
          </div>
        </template>
      </Card>

      <Card class="gap-5 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Webhook class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Other systems</h2>
            <p class="text-sm text-muted-foreground">Let Home Assistant, a script or a doorbell make your robot say or show something. To switch your lights by voice, see <NuxtLink to="/smart-home" class="font-semibold text-primary">Smart home</NuxtLink>.</p>
          </div>
        </div>
        <p class="text-sm text-muted-foreground">
          Send a message to this address from anything on your home network. It arrives like the robot's own alerts, so mute, soft mode and do not disturb all apply. Choose how loud it is under “Other systems” on
          <NuxtLink to="/sound" class="font-semibold text-primary">Sound &amp; alerts</NuxtLink>.
        </p>
        <div class="flex gap-2">
          <Input :model-value="notifyUrl" readonly aria-label="Address for messages" class="flex-1 font-mono text-xs" @focus="($event.target as HTMLInputElement).select()" />
          <Button variant="outline" @click="copyText(notifyUrl, 'Address copied.')"><Copy /> Copy</Button>
        </div>
        <div class="space-y-3">
          <div v-for="s in notifySamples" :key="s.title" class="rounded-2xl bg-muted/50 p-4">
            <div class="flex items-center justify-between gap-2">
              <p class="text-sm font-bold">{{ s.title }}</p>
              <Button variant="ghost" size="sm" @click="copyText(s.code, 'Copied.')"><Copy /> Copy</Button>
            </div>
            <pre class="mt-2 overflow-x-auto text-xs leading-relaxed" tabindex="0"><code>{{ s.code }}</code></pre>
          </div>
        </div>
        <p class="text-xs text-muted-foreground">
          Only <code>text</code> is needed. You can add <code>title</code> (a few words for its chest), <code>robot</code> (a name; left out, every robot gets it), <code>expression</code>, <code>chest</code> and <code>gesture</code>.
          Like this portal, the address has no password: keep it on your home network.
        </p>
        <div class="flex justify-end"><Button variant="secondary" :disabled="sendingNote" @click="tryNotify"><LoaderCircle v-if="sendingNote" class="animate-spin" /><Send v-else /> Send a test message</Button></div>
      </Card>
      <Card v-if="hooks" class="gap-5 px-6 lg:col-span-2">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="flex items-center gap-2 text-lg font-extrabold"><Webhook class="size-5 text-primary" /> Tell another system</h2>
            <p class="text-sm text-muted-foreground">The other direction: when something happens here, the server posts it to an address of yours. Switch the lights on when you sit down, get a phone message when somebody is at your desk.</p>
          </div>
          <Switch v-model="hooks.enabled" aria-label="Tell another system" />
        </div>
        <Field label="Address" hint="Anything that takes a JSON POST: a Home Assistant webhook (http://homeassistant.local:8123/api/webhook/pico-bot), Node-RED, ntfy.">
          <Input v-model="hooks.url" placeholder="http://homeassistant.local:8123/api/webhook/pico-bot" maxlength="400" />
        </Field>
        <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label v-for="e in hookEvents" :key="e.key" class="flex items-start gap-2 rounded-2xl bg-background/40 px-3 py-2.5 text-sm">
            <input type="checkbox" class="mt-1" :checked="hooks.events.includes(e.key)" @change="hooks.events = hooks.events.includes(e.key) ? hooks.events.filter((k) => k !== e.key) : [...hooks.events, e.key]">
            <span><span class="block font-bold">{{ e.label }}</span><span class="text-xs text-muted-foreground">{{ e.blurb }}</span></span>
          </label>
        </div>
        <p class="text-xs text-muted-foreground">Each one arrives as <code>{ "event": "arrived", "robot": "Pico", "at": "…" }</code>, with a few more fields depending on the event. Whether somebody is there right now can also be asked for: <code>GET /api/presence</code>.</p>
        <div class="flex flex-wrap items-center justify-end gap-3">
          <span v-if="hookResult" class="text-sm" :class="hookResult.ok ? 'text-good' : 'text-destructive'">{{ hookResult.ok ? 'It arrived' : 'It did not arrive' }} ({{ hookResult.status }})</span>
          <Button variant="secondary" :disabled="!hooks.url || testingHook" @click="testHook"><LoaderCircle v-if="testingHook" class="animate-spin" /><Send v-else /> Send a test</Button>
        </div>
      </Card>
    </div>
  </div>
  <PageLoading v-else />
</template>
