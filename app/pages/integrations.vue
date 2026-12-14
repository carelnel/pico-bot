<script setup lang="ts">
import { clone } from '~/lib/utils'
import { CalendarDays, CloudSun, Droplets, MapPin, Plus, RefreshCw, Search, Trash2, Wind } from '@lucide/vue'
import type { Settings } from '~~/shared/settings'
import { weatherEmoji } from '~~/shared/weather'

const { settings, save } = useSettings()
const weather = ref<Settings['weather'] | null>(null)
const calendar = ref<Settings['calendar'] | null>(null)
watch(
  settings,
  (s) => {
    if (s && !weather.value) {
      weather.value = clone(s.weather)
      calendar.value = clone(s.calendar)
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
  <div v-if="weather && calendar">
    <PageHeader eyebrow="Integrations" title="Weather & calendar" subtitle="Your robots can tell you what's coming: just ask &quot;what's the weather tomorrow?&quot; or &quot;what's on today?&quot;" />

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
          <Switch v-model="weather.enabled" @update:model-value="saveWeather" />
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
          <Switch v-model="calendar.enabled" @update:model-value="saveCalendar" />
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
    </div>
  </div>
</template>
