<script setup lang="ts">
import { Gauge, LoaderCircle } from '@lucide/vue'
import type { SpeedState } from '~~/shared/speedtest'
import { DIAL_MARKS, dialAmount, speedFigure } from '~~/shared/speedtest'
import { ago } from '~/lib/time'

// The internet speed test: the same dial the robot shows on its face, live, and the last results.
// The server measures (so it is the line the server is on), the robot shows and says it.
const props = defineProps<{ robotId: string; name: string; online: boolean; fg?: string; bg?: string; accent?: string }>()
const state = ref<SpeedState | null>(null)
const starting = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function load() {
  state.value = (await $fetch<SpeedState>('/api/speedtest').catch(() => null)) ?? state.value
  clearTimeout(timer)
  // A few times a second while one runs (also one that was asked for out loud), now and then otherwise.
  timer = setTimeout(load, state.value?.running ? 300 : 5000)
}
onMounted(load)
onBeforeUnmount(() => clearTimeout(timer))

async function agree(yes: boolean) {
  state.value = (await api<SpeedState>('/api/speedtest', { method: 'POST', body: { agree: yes } })) ?? state.value
}
async function start() {
  starting.value = true
  const s = await api<SpeedState>('/api/speedtest', { method: 'POST', body: { robotId: props.online ? props.robotId : null } })
  if (s) state.value = s
  starting.value = false
  void load()
}

const uploading = computed(() => state.value?.phase === 'upload')
const measuring = computed(() => Boolean(state.value?.running) && ['download', 'upload'].includes(state.value!.phase))
const last = computed(() => state.value?.history[0] ?? null)
/** What the dial points at: the speed right now, or the last download when nothing runs. */
const shown = computed(() => (measuring.value ? state.value!.mbps : state.value?.running ? 0 : last.value?.down ?? 0))
const amount = computed(() => dialAmount(shown.value))
const figure = computed(() => speedFigure(shown.value))
const color = computed(() => (uploading.value ? props.accent ?? '#ff6b9a' : props.fg ?? '#93e3fb'))
const caption = computed(() => {
  const s = state.value
  if (!s?.running) return last.value ? `${figure.value.unit} down` : 'No test yet'
  if (s.phase === 'download') return `${figure.value.unit} down`
  if (s.phase === 'upload') return `${figure.value.unit} up`
  return 'Get ready'
})
const DOTS = 37
const dots = computed(() => Array.from({ length: DOTS }, (_, i) => {
  const a = ((135 + (270 * i) / (DOTS - 1)) * Math.PI) / 180
  return { x: 120 + 110 * Math.cos(a), y: 120 + 110 * Math.sin(a), on: i < Math.round(amount.value * DOTS) }
}))
const marks = DIAL_MARKS.slice(1, -1).map((m, i) => {
  const a = ((135 + (270 * (i + 1)) / (DIAL_MARKS.length - 1)) * Math.PI) / 180
  return { label: String(m), x: 120 + 90 * Math.cos(a), y: 120 + 90 * Math.sin(a) }
})
const show = (mbps: number) => {
  const f = speedFigure(mbps)
  return `${f.figure} ${f.unit}`
}
</script>

<template>
  <Card v-if="state" class="gap-4 px-5 sm:px-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-lg font-extrabold">Internet speed test</h2>
      <Button v-if="state.agreed" class="rounded-xl" :disabled="state.running || starting" @click="start">
        <LoaderCircle v-if="state.running || starting" class="animate-spin" /><Gauge v-else />
        {{ state.running ? 'Testing...' : 'Run a speed test' }}
      </Button>
    </div>

    <div v-if="!state.agreed" class="space-y-3 text-sm">
      <p>
        {{ name }} can measure your internet line and show it on a dial on its face. Say "run a speed test", or press the button here.
        The Pico-Bot server does the measuring, so it is always the line the server is on, wherever the robot is.
      </p>
      <p class="text-muted-foreground">
        The test is run with Measurement Lab (M-Lab), a free and open measurement service. Each test sends about ten seconds of data each way to one of its
        test servers. M-Lab keeps and publishes the results as open data, together with the public IP address of your internet connection. No other
        information about you or your robot is sent.
        <a href="https://www.measurementlab.net/privacy/" target="_blank" rel="noopener" class="font-semibold text-primary">M-Lab's privacy policy</a>
      </p>
      <Button class="rounded-xl" @click="agree(true)"><Gauge /> I agree, switch on speed tests</Button>
    </div>

    <div v-else class="flex flex-wrap items-center gap-x-8 gap-y-4">
      <svg viewBox="0 0 240 240" class="size-44 shrink-0 rounded-full sm:size-52" role="img" :aria-label="state.running ? `Speed test running: ${show(shown)}` : last ? `Last download speed: ${show(last.down)}` : 'Speed dial'">
        <circle cx="120" cy="120" r="120" :fill="bg ?? '#0b0f18'" />
        <circle v-for="(d, i) in dots" :key="i" :cx="d.x" :cy="d.y" r="5" :fill="color" :opacity="d.on ? 1 : 0.2" />
        <text v-for="m in marks" :key="m.label" :x="m.x" :y="m.y + 4" text-anchor="middle" font-size="11" font-weight="700" :fill="fg ?? '#93e3fb'" opacity="0.55">{{ m.label }}</text>
        <g class="needle" :style="{ transform: `rotate(${135 + 270 * amount}deg)` }">
          <polygon points="108,120 120,115 182,119 182,121 120,125" fill="#fff" />
        </g>
        <circle cx="120" cy="120" r="7" :fill="color" />
        <circle cx="120" cy="120" r="3" :fill="bg ?? '#0b0f18'" />
        <text x="120" y="197" text-anchor="middle" font-size="34" font-weight="800" :fill="color" class="tabular-nums">{{ state.running && !measuring ? '0' : figure.figure }}</text>
        <text x="120" y="214" text-anchor="middle" font-size="10" font-weight="700" letter-spacing="1" :fill="fg ?? '#93e3fb'" opacity="0.55">{{ caption.toUpperCase() }}</text>
      </svg>

      <div class="min-w-[14rem] flex-1 space-y-3 text-sm">
        <p v-if="state.phase === 'failed' && !state.running" class="font-semibold text-destructive">The last test didn't work: {{ state.error }}</p>
        <div v-if="last" class="grid grid-cols-3 gap-2">
          <div class="rounded-xl border bg-background/40 px-3 py-2"><p class="text-xs font-bold text-muted-foreground">Download</p><p class="text-base font-extrabold tabular-nums">{{ show(last.down) }}</p></div>
          <div class="rounded-xl border bg-background/40 px-3 py-2"><p class="text-xs font-bold text-muted-foreground">Upload</p><p class="text-base font-extrabold tabular-nums">{{ show(last.up) }}</p></div>
          <div class="rounded-xl border bg-background/40 px-3 py-2"><p class="text-xs font-bold text-muted-foreground">Ping</p><p class="text-base font-extrabold tabular-nums">{{ last.ping === null ? '-' : `${Math.max(1, Math.round(last.ping))} ms` }}</p></div>
        </div>
        <p v-if="last" class="text-muted-foreground">Measured {{ ago(last.at) }}{{ last.place ? `, against a test server in ${last.place}` : '' }}.</p>
        <p v-if="state.running" class="font-semibold">{{ state.phase === 'download' ? 'Measuring the download...' : state.phase === 'upload' ? 'Measuring the upload...' : online ? `Waiting for ${name} to show its dial...` : 'Finding a test server...' }}</p>
        <p v-else-if="!last" class="text-muted-foreground">Nothing measured yet. Press the button, or say "run a speed test" to {{ name }}.</p>
        <ul v-if="state.history.length > 1" class="space-y-0.5 text-xs text-muted-foreground">
          <li v-for="r in state.history.slice(1, 5)" :key="r.at" class="tabular-nums">{{ ago(r.at) }}: {{ show(r.down) }} down, {{ show(r.up) }} up</li>
        </ul>
        <p class="text-xs text-muted-foreground">
          This is the internet line the Pico-Bot server is on. One connection is used, so a very fast line can read a little lower than on other speed tests.
          {{ online ? `${name} shows the dial and says the result.` : `${name} is offline, so only this page shows it.` }}
          Run with <a href="https://www.measurementlab.net/privacy/" target="_blank" rel="noopener" class="font-semibold text-primary">Measurement Lab</a>, which publishes the results with your connection's IP address.
          <button type="button" class="font-semibold text-primary" @click="agree(false)">Switch speed tests off</button>
        </p>
      </div>
    </div>
  </Card>
</template>

<style scoped>
.needle {
  transform-origin: 120px 120px;
  transition: transform 0.3s ease-out;
}
@media (prefers-reduced-motion: reduce) {
  .needle {
    transition: none;
  }
}
</style>
