<script setup lang="ts">
import { ArrowDown, ArrowUp, Gauge } from '@lucide/vue'
import type { SpeedLog } from '~~/shared/speedtest'
import { speedFigure, speedSchedules, speedSummary, testMegabytes } from '~~/shared/speedtest'

/** The internet line over time: every speed test there has been, what is usual, when it was slow, and testing by itself. */
const props = defineProps<{ days: number }>()
const { settings } = useSettings()
const log = ref<SpeedLog | null>(null)
const load = async () => (log.value = (await $fetch<SpeedLog>('/api/speedtest/log', { query: { days: props.days } }).catch(() => null)) ?? log.value)
usePoll(load, 30_000)
watch(() => props.days, load)

const moment = (at: string) => new Date(at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const show = (mbps: number) => {
  const f = speedFigure(mbps)
  return `${f.figure} ${f.unit}`
}
const short = (mbps: number) => (mbps >= 1000 ? `${Math.round(mbps / 100) / 10}G` : mbps >= 10 || mbps === 0 ? String(Math.round(mbps)) : mbps.toFixed(1))
const line = (key: 'down' | 'up') => (log.value?.points ?? []).map((p) => ({ at: Date.parse(p.at), value: p[key] }))
// A gap in the line is a stretch without tests: more than two days when it tests by itself.
const gap = computed(() => (log.value?.perDay ? 2 : 14) * 86400_000)
const hourOf = (at: string) => Number(new Date(at).toLocaleString('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: settings.value?.clock.timeZone || undefined }))
const summary = computed(() => speedSummary(log.value?.points ?? [], hourOf))
const good = computed(() => (log.value?.points ?? []).filter((p) => p.down !== null).length)
const partTop = computed(() => Math.max(1, ...summary.value.parts.map((p) => p.down)))

const saving = ref(false)
async function schedule(perDay: number) {
  saving.value = true
  const r = await api('/api/speedtest/schedule', { method: 'PUT', body: { perDay } })
  saving.value = false
  if (r) await load()
}
const choices = speedSchedules.map((n) => ({ value: n as number, label: n ? `${n} a day` : 'Off' }))
const data = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toFixed(mb >= 10_000 ? 0 : 1)} GB` : `${Math.max(1, Math.round(mb))} MB`)
const uses = computed(() => {
  const u = summary.value.usual
  if (!u) return ''
  const one = testMegabytes(u.down, u.up)
  return log.value?.perDay ? `At your speed one test takes about ${data(one)}, so about ${data(one * log.value.perDay * 30)} a month.` : `At your speed one test takes about ${data(one)}.`
})
</script>

<template>
  <Card v-if="log" class="gap-4 px-6">
    <h2 class="flex items-center gap-2 text-lg font-extrabold"><Gauge class="size-5 text-primary" /> Your internet speed</h2>

    <p v-if="!log.agreed" class="text-sm text-muted-foreground">Speed tests are off. Switch them on on <NuxtLink :to="currentRobotId ? `/robots/${currentRobotId}#internet-speed-test` : '/'" class="font-semibold text-primary">your robot's page</NuxtLink>, where you can read who does the measuring. After that this chart fills up.</p>
    <template v-else>
      <div class="space-y-2">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p id="speed-schedule" class="text-sm font-bold">Test by itself</p>
          <Segmented :model-value="log.perDay" :options="choices" size="sm" aria-labelledby="speed-schedule" :class="saving ? 'opacity-60' : ''" @update:model-value="(v) => schedule(Number(v))" />
        </div>
        <p class="text-xs text-pretty text-muted-foreground">
          <template v-if="log.perDay">At a different moment each time, so quiet and busy hours both show. {{ log.next ? `The next one is around ${moment(log.next)}.` : '' }}</template>
          {{ uses }}
          Measurement Lab, which measures, asks for no more than four a day. Every result is published with your connection's public IP address.
        </p>
      </div>

      <p v-if="!good" class="rounded-xl bg-background/40 px-4 py-6 text-center text-sm text-muted-foreground">No test in this period yet. Say “run a speed test”, or let it test by itself.</p>
      <template v-else>
        <p v-if="summary.usual" class="text-sm">Usually <strong>{{ show(summary.usual.down) }}</strong> down and <strong>{{ show(summary.usual.up) }}</strong> up, from {{ good }} test{{ good === 1 ? '' : 's' }}. <template v-if="summary.failed">{{ summary.failed }} more got no answer: the internet may have been down then.</template></p>
        <div class="grid gap-6 lg:grid-cols-2">
          <div v-for="[key, title, icon] in [['down', 'Download', ArrowDown], ['up', 'Upload', ArrowUp]] as const" :key="key" class="min-w-0">
            <p class="mb-1 flex items-center gap-1.5 text-sm font-bold"><component :is="icon" class="size-4 text-primary" /> {{ title }} <span class="font-normal text-muted-foreground">in Mbps</span></p>
            <ChartLine :points="line(key)" :format="short" :floor="0" :gap-ms="gap" :height="180" :label="`${title} speed over time, in megabits per second`" empty="One test so far. The line starts at the second." />
          </div>
        </div>
        <div class="grid gap-6 lg:grid-cols-2">
          <div v-if="summary.parts.length > 1">
            <p class="mb-2 text-sm font-bold">Usual download by time of day</p>
            <ul class="space-y-2">
              <li v-for="p in summary.parts" :key="p.label" class="text-sm">
                <div class="flex justify-between gap-2"><span class="font-semibold">{{ p.label }}</span><span class="text-muted-foreground tabular-nums">{{ show(p.down) }} <span class="text-xs">({{ p.tests }} tests)</span></span></div>
                <div class="mt-1 h-2 rounded-full bg-muted/70"><div class="h-2 rounded-full bg-primary" :style="{ width: `${(p.down / partTop) * 100}%` }" /></div>
              </li>
            </ul>
          </div>
          <div v-if="good >= 4">
            <p class="mb-2 text-sm font-bold">Slow moments</p>
            <p v-if="!summary.slow.length" class="text-sm text-muted-foreground">None: no test came in at less than 60% of the usual speed.</p>
            <ul v-else class="space-y-1 text-sm">
              <li v-for="p in summary.slow.slice(0, 6)" :key="p.at" class="flex justify-between gap-2 rounded-lg bg-background/40 px-3 py-1.5"><span>{{ moment(p.at) }}</span><span class="font-semibold tabular-nums">{{ show(p.down!) }}</span></li>
            </ul>
            <p v-if="summary.slow.length > 6" class="mt-1 text-xs text-muted-foreground">and {{ summary.slow.length - 6 }} more</p>
          </div>
        </div>
      </template>
    </template>
  </Card>
</template>
