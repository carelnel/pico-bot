<script setup lang="ts">
import { Award, CalendarDays, Clock, Download, Flame, MessageCircle, Sofa, Timer, Trophy, Zap } from '@lucide/vue'
import { voiceCommands } from '~~/shared/commands'

interface Day { day: string; [metric: string]: number | string }
interface Charts {
  days: Day[]
  heat: number[][]
  kinds: { key: string; n: number }[]
  totals: { sum: Record<string, number>; streak: number; longest: number; days: number; best: { day: string; talks: number } }
  badges: { key: string; title: string; how: string; got: boolean; progress: number }[]
}
const range = ref(30)
const ranges = [{ value: 7, label: 'Week' }, { value: 30, label: 'Month' }, { value: 90, label: '3 months' }, { value: 365, label: 'Year' }]
const data = ref<Charts | null>(null)
async function load() {
  data.value = (await api<Charts>(`/api/stats/charts?days=${range.value}`)) ?? data.value
}
watch(range, load)
usePoll(load, 30_000)

const n = (d: Day, k: string) => Number(d[k] ?? 0)
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, range.value > 90 ? { month: 'short' } : { day: 'numeric', month: 'short' })
const dayTip = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
// A year of days is too many bars: by week then.
function series(metric: string, scale = 1) {
  const days = data.value?.days ?? []
  if (range.value <= 90) return days.map((d) => ({ label: dayLabel(d.day), tip: dayTip(d.day), value: n(d, metric) / scale }))
  const out: { label: string; tip: string; value: number }[] = []
  for (let i = 0; i < days.length; i += 7) {
    const week = days.slice(i, i + 7)
    out.push({ label: dayLabel(week[0]!.day), tip: `Week of ${dayTip(week[0]!.day)}`, value: week.reduce((s, d) => s + n(d, metric), 0) / scale })
  }
  return out
}
const sum = (metric: string) => (data.value?.days ?? []).reduce((s, d) => s + n(d, metric), 0)
const today = computed(() => data.value?.days[data.value.days.length - 1])
const hours = (seconds: number) => (seconds >= 3600 ? `${(seconds / 3600).toFixed(1)} h` : `${Math.round(seconds / 60)} min`)
const answerTime = computed(() => {
  const talks = sum('talks')
  return talks ? sum('ms') / talks / 1000 : 0
})
const speed = computed(() => (data.value?.days ?? []).filter((d) => n(d, 'talks') > 0).map((d) => ({ label: dayLabel(d.day), tip: dayTip(d.day), value: n(d, 'ms') / n(d, 'talks') / 1000 })))
const hasPresence = computed(() => sum('present_s') > 0 || (data.value?.totals.sum.present_s ?? 0) > 0)

const kindName = (key: string) => (key === 'ai' ? 'Answered by the AI' : key === 'own' ? 'Your own commands' : voiceCommands.find((c) => c.key === key)?.title ?? key.replaceAll('_', ' '))
const kinds = computed(() => {
  const all = data.value?.kinds ?? []
  const top = all.slice(0, 8)
  const rest = all.slice(8).reduce((s, k) => s + k.n, 0)
  return rest ? [...top, { key: 'everything else', n: rest }] : top
})
const kindTop = computed(() => Math.max(1, ...kinds.value.map((k) => k.n)))
const aiShare = computed(() => {
  const all = data.value?.kinds ?? []
  const total = all.reduce((s, k) => s + k.n, 0)
  return total ? Math.round(((all.find((k) => k.key === 'ai')?.n ?? 0) / total) * 100) : null
})

const tiles = computed(() => {
  const t = data.value?.totals
  const d = today.value
  if (!t || !d) return []
  return [
    { icon: MessageCircle, value: n(d, 'talks').toLocaleString(), label: 'conversations today', sub: `${(t.sum.talks ?? 0).toLocaleString()} in all` },
    { icon: Flame, value: String(t.streak), label: t.streak === 1 ? 'day in a row' : 'days in a row', sub: `longest: ${t.longest}` },
    ...(hasPresence.value ? [{ icon: Sofa, value: hours(n(d, 'present_s')), label: 'at your desk today', sub: `${hours(sum('present_s'))} this ${ranges.find((r) => r.value === range.value)!.label.toLowerCase()}` }] : []),
    { icon: Zap, value: answerTime.value ? `${answerTime.value.toFixed(1)} s` : 'n/a', label: 'to answer, on average', sub: 'hearing, thinking and speaking' },
    { icon: Timer, value: String((t.sum.timers ?? 0) + (t.sum.alarms ?? 0) + (t.sum.reminders ?? 0)), label: 'timers, alarms and reminders', sub: 'since counting began' },
    { icon: Trophy, value: t.best.talks ? String(t.best.talks) : 'n/a', label: 'most in one day', sub: t.best.day ? dayTip(t.best.day) : 'not yet' },
  ]
})
</script>

<template>
  <div>
    <PageHeader eyebrow="Everyday" title="Stats" subtitle="How much you and your robot get up to. Counted on this server, shared with nobody.">
      <Segmented v-model="range" :options="ranges" size="sm" />
      <a href="/api/stats/export" class="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-semibold hover:bg-muted"><Download class="size-4" /> Spreadsheet</a>
    </PageHeader>
    <div v-if="!data" class="grid gap-6 xl:grid-cols-2" aria-busy="true"><div class="skeleton h-28 xl:col-span-2" /><div class="skeleton h-72" /><div class="skeleton h-72" /></div>
    <div v-else class="grid gap-6 xl:grid-cols-6">
      <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:col-span-6 xl:grid-cols-6">
        <Card v-for="t in tiles" :key="t.label" class="gap-1 px-5 py-4">
          <component :is="t.icon" class="size-5 text-primary" />
          <p class="text-3xl font-extrabold tracking-tight tabular-nums">{{ t.value }}</p>
          <p class="text-sm font-semibold">{{ t.label }}</p>
          <p class="text-xs text-muted-foreground">{{ t.sub }}</p>
        </Card>
      </div>

      <Card class="gap-3 px-6 xl:col-span-4">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><MessageCircle class="size-5 text-primary" /> Conversations {{ range > 90 ? 'per week' : 'per day' }}</h2>
        <p class="text-sm text-muted-foreground">{{ sum('talks').toLocaleString() }} in this period, and it said about {{ sum('words').toLocaleString() }} words.</p>
        <ChartBars :points="series('talks')" unit="conversations" :height="300" />
      </Card>
      <Card class="gap-3 px-6 xl:col-span-2">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Award class="size-5 text-primary" /> What you ask for</h2>
        <p v-if="!kinds.length" class="text-sm text-muted-foreground">Nothing yet in this period. Kinds are counted from version 0.10 on.</p>
        <p v-else-if="aiShare !== null" class="text-sm text-muted-foreground">{{ aiShare }}% went to the AI; the rest were built-in commands, answered on the spot.</p>
        <ul class="space-y-2">
          <li v-for="k in kinds" :key="k.key" class="text-sm">
            <div class="flex justify-between gap-2"><span class="truncate font-semibold">{{ kindName(k.key) }}</span><span class="text-muted-foreground tabular-nums">{{ k.n }}</span></div>
            <div class="mt-1 h-2 rounded-full bg-muted/70"><div class="h-2 rounded-full bg-primary" :style="{ width: `${(k.n / kindTop) * 100}%` }" /></div>
          </li>
        </ul>
      </Card>

      <Card class="gap-3 px-6 xl:col-span-3">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><CalendarDays class="size-5 text-primary" /> When you talk</h2>
        <ChartHeat :cells="data.heat" />
      </Card>
      <Card class="gap-3 px-6 xl:col-span-3">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Zap class="size-5 text-primary" /> How fast it answers</h2>
        <p class="text-sm text-muted-foreground">Seconds from the end of your sentence to the start of its answer, averaged per day. Lower is better.</p>
        <ChartBars :points="speed" :format="(v: number) => `${v.toFixed(1)} s`" />
      </Card>

      <Card v-if="hasPresence" class="gap-3 px-6 xl:col-span-3">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Sofa class="size-5 text-primary" /> Time at your desk</h2>
        <p class="text-sm text-muted-foreground">Hours the presence sensor saw somebody. {{ sum('arrivals') }} arrivals and {{ sum('breaks') }} suggested breaks taken in this period.</p>
        <ChartBars :points="series('present_s', 3600)" :format="(v: number) => `${v.toFixed(1)} h`" />
      </Card>
      <Card v-else class="justify-center gap-3 px-6 xl:col-span-3">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Sofa class="size-5 text-primary" /> Time at your desk</h2>
        <p class="text-sm text-muted-foreground">With a presence sensor (a small radar board such as the RD-04) your robot knows when you are there: this chart then shows your hours at the desk, and it dozes off when you leave and says hello when you are back.</p>
        <p class="text-sm"><NuxtLink to="/firmware#whats-fitted" class="font-semibold text-primary">How to fit one</NuxtLink></p>
      </Card>
      <Card class="gap-3 px-6 xl:col-span-3">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Clock class="size-5 text-primary" /> Switched on and awake</h2>
        <p class="text-sm text-muted-foreground">Hours a day it was awake (not dozing). It was online for {{ hours(sum('online_s')) }} in this period, with {{ sum('restarts') }} restart{{ sum('restarts') === 1 ? '' : 's' }}.</p>
        <ChartBars :points="series('awake_s', 3600)" :format="(v: number) => `${v.toFixed(1)} h`" />
      </Card>

      <SpeedHistory id="your-internet-speed" class="xl:col-span-6" :days="range" />

      <Card class="gap-4 px-6 xl:col-span-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Trophy class="size-5 text-primary" /> Badges <span class="text-sm font-semibold text-muted-foreground">{{ data.badges.filter((b) => b.got).length }} of {{ data.badges.length }}</span></h2>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div v-for="b in data.badges" :key="b.key" class="rounded-2xl border px-4 py-3" :class="b.got ? 'border-primary/50 bg-primary/10' : 'border-border bg-background/40'">
            <div class="flex items-center gap-2">
              <Award class="size-5" :class="b.got ? 'text-primary' : 'text-muted-foreground/50'" />
              <p class="font-bold" :class="b.got ? '' : 'text-muted-foreground'">{{ b.title }}</p>
              <span v-if="b.got" class="ml-auto text-xs font-bold text-primary">Earned</span>
            </div>
            <p class="mt-1 text-xs text-muted-foreground">{{ b.how }}</p>
            <div v-if="!b.got" class="mt-2 h-1.5 rounded-full bg-muted/70"><div class="h-1.5 rounded-full bg-primary/70" :style="{ width: `${Math.round(b.progress * 100)}%` }" /></div>
          </div>
        </div>
      </Card>
    </div>
  </div>
</template>
