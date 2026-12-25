<script setup lang="ts">
import { Activity, CircleAlert, CircleCheck, CircleX, Cpu, Download, Eraser, FileText, FolderOpen, HardDrive, Info, LoaderCircle, RefreshCw, Server, Thermometer, Trash2, Wifi } from '@lucide/vue'

interface Progress { version: string; state: string; step: number; total: number; error?: string }
interface Files { at: string; free: number | null; total: number | null; files: { name: string; size: number }[] }
interface Robot {
  id: string; name: string; board: string | null; online: boolean; firmware: string | null; ip: string | null; lastSeen: string | null
  state: { rssi?: number | null; uptime?: number | null; freeMemory?: number | null; memoryTotal?: number | null; storageFree?: number | null; storageTotal?: number | null; temp?: number | null; lag?: number | null; ssid?: string | null; mode?: string | null }
  signal: { label: string; state: 'good' | 'warn' | 'bad' }
  restart: string; update: string; progress: Progress | null; files: Files | null; reportsHealth: boolean
}
interface Report { id: number; robotId: string | null; source: string; level: 'crash' | 'error' | 'warn' | 'info'; title: string; detail: string | null; seen: boolean; createdAt: string }
interface Diag { firmware: string; version: string; robots: Robot[]; reports: Report[]; unseen: number; server: { node: string; platform: string; uptime: number; memory: number; dbBytes: number; diskFree: number | null; timeZone: string; speech: boolean }; hooks: unknown[] }
interface Sample { at: string; memory: number | null; rssi: number | null; storage: number | null; temp: number | null; lag: number | null; late: number }

const diag = ref<Diag | null>(null)
const { robot: current, robotId, pick } = useCurrentRobot()
const robot = computed(() => diag.value?.robots.find((r) => r.id === robotId.value) ?? null)
async function load() {
  const d = await $fetch<Diag>('/api/diagnostics').catch(() => null)
  if (!d) return
  diag.value = d
}
usePoll(load, 5000)
// Opening the page is reading the list.
onMounted(() => setTimeout(() => void $fetch('/api/diagnostics/seen', { method: 'POST' }).catch(() => null), 3000))

const hours = ref(24)
const spans = [{ value: 6, label: '6 hours' }, { value: 24, label: 'Day' }, { value: 168, label: 'Week' }, { value: 336, label: '2 weeks' }]
const samples = ref<Sample[]>([])
async function loadSamples() {
  if (!robot.value) return
  samples.value = (await $fetch<Sample[]>(`/api/diagnostics/samples?robot=${robot.value.id}&hours=${hours.value}`).catch(() => null)) ?? []
}
watch([() => robot.value?.id, hours], loadSamples, { immediate: true })
usePoll(loadSamples, 60_000)
const line = (key: 'memory' | 'rssi' | 'temp' | 'lag', scale = 1) => samples.value.map((s) => ({ at: Date.parse(s.at), value: s[key] === null ? null : (s[key] as number) / scale }))
const late = computed(() => samples.value.reduce((n, s) => n + s.late, 0))

const kb = (n?: number | null) => (n === null || n === undefined ? 'n/a' : n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`)
const since = (seconds?: number | null) => {
  if (seconds === null || seconds === undefined) return 'n/a'
  if (seconds >= 2 * 86400) return `${Math.round(seconds / 86400)} days`
  if (seconds >= 2 * 3600) return `${Math.round(seconds / 3600)} hours`
  const m = Math.max(1, Math.round(seconds / 60))
  return m === 1 ? '1 minute' : `${m} minutes`
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const tiles = computed(() => {
  const r = robot.value
  if (!r) return []
  const s = r.state
  const memoryLow = typeof s.freeMemory === 'number' && s.freeMemory < 60_000
  const storageLow = typeof s.storageFree === 'number' && s.storageFree < 150_000
  return [
    { icon: Wifi, label: 'Wi-Fi signal', value: r.signal.label.replace(/^./, (c) => c.toUpperCase()), sub: s.rssi ? `${s.rssi} dBm${s.ssid ? ` on ${s.ssid}` : ''}` : 'not reported', tone: r.signal.state },
    { icon: Cpu, label: 'Memory free', value: kb(s.freeMemory), sub: s.memoryTotal ? `of ${kb(s.memoryTotal)}` : '', tone: memoryLow ? 'bad' : 'good' },
    { icon: HardDrive, label: 'Storage free', value: kb(s.storageFree), sub: s.storageTotal ? `of ${kb(s.storageTotal)}` : 'needs firmware 0.10', tone: storageLow ? 'warn' : 'good' },
    { icon: Thermometer, label: 'Chip temperature', value: typeof s.temp === 'number' ? `${Math.round(s.temp)} °C` : 'n/a', sub: 'a little above the room', tone: typeof s.temp === 'number' && s.temp > 70 ? 'warn' : 'good' },
    { icon: Activity, label: 'Running for', value: since(s.uptime), sub: `last start: ${r.restart}`, tone: 'good' },
  ] as const
})
const tone = { good: 'text-good', warn: 'text-warn-text', bad: 'text-destructive' }

// Problems
const levelIcon = { crash: CircleX, error: CircleX, warn: CircleAlert, info: Info }
const levelTone = { crash: 'text-destructive', error: 'text-destructive', warn: 'text-warn-text', info: 'text-muted-foreground' }
const showInfo = ref(false)
const listed = computed(() => (diag.value?.reports ?? []).filter((r) => showInfo.value || r.level !== 'info'))
const reports = computed(() => listed.value.filter((r) => !r.robotId || r.robotId === robotId.value))
/** The other robots with something in the list: a way there, so nothing goes unnoticed. */
const elsewhere = computed(() => (diag.value?.robots ?? []).filter((r) => r.id !== robotId.value).map((r) => ({ id: r.id, name: r.name, count: listed.value.filter((x) => x.robotId === r.id).length })).filter((r) => r.count))
const open = ref<number | null>(null)
const robotName = (id: string | null) => (id ? diag.value?.robots.find((r) => r.id === id)?.name ?? 'a robot' : 'this server')
async function clearReports() {
  if (!(await confirmIt({ title: 'Clear the whole list?', text: 'Every problem report of every robot and of this server is removed. New ones still arrive.', yes: 'Clear the list', danger: true }))) return
  await api('/api/diagnostics/reports', { method: 'DELETE' })
  load()
}

// The robot's own files
const asking = ref('')
const file = ref<{ name: string; size: number; text: string; cut: boolean; at: string } | null>(null)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function listFiles() {
  if (!robot.value) return
  const before = robot.value.files?.at
  asking.value = 'list'
  if (await api(`/api/robots/${robot.value.id}/files`, { method: 'POST', body: { action: 'list' } })) {
    for (let i = 0; i < 12 && robot.value.files?.at === before; i++) { await sleep(1000); await load() }
    if (robot.value.files?.at === before) useToast().bad('The robot didn\'t answer. Is it busy or asleep?')
  }
  asking.value = ''
}
async function readFile(name: string) {
  if (!robot.value) return
  const id = robot.value.id
  const asked = Date.now()
  asking.value = name
  if (await api(`/api/robots/${id}/files`, { method: 'POST', body: { action: 'read', name } })) {
    for (let i = 0; i < 12; i++) {
      await sleep(1000)
      const got = (await $fetch<{ file: typeof file.value }>(`/api/robots/${id}/files?name=${encodeURIComponent(name)}`).catch(() => null))?.file
      if (got && Date.parse(got.at) >= asked - 2000) { file.value = got; break }
    }
    if (file.value?.name !== name) useToast().bad('The robot didn\'t send it. Only text files can be read.')
  }
  asking.value = ''
}
async function removeLog(name: string) {
  if (!robot.value || !(await confirmIt({ title: `Delete ${name} from the robot?`, text: 'The file is removed from the robot itself. Program files come back with the next update; your own files do not.', yes: 'Delete the file', danger: true }))) return
  if (await api(`/api/robots/${robot.value.id}/files`, { method: 'POST', body: { action: 'remove', name } })) {
    if (file.value?.name === name) file.value = null
    await sleep(2500)
    listFiles()
  }
}
const readable = (name: string) => /\.(py|json|log|txt)$/.test(name)
const what = (name: string) => ({ 'error.log': 'crashes it wrote down', 'error.old.log': 'older crashes', 'robot.json': 'its pairing, Wi-Fi networks and pins', 'settings.json': 'the settings it keeps for when the server is away', 'config.py': 'what it was built with', 'boot_fails': 'crashes in a row at start', 'main.py': 'starts the robot' }[name] ?? '')
</script>

<template>
  <div>
    <PageHeader eyebrow="Setup" title="Diagnostics" subtitle="How your robot is doing, what went wrong lately, and a look inside.">
      <a href="/api/diagnostics/bundle" class="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-semibold hover:bg-muted" title="Everything somebody helping you would ask for. No passwords, keys or conversations."><Download class="size-4" /> Support file</a>
    </PageHeader>
    <div v-if="!diag" class="grid gap-6 xl:grid-cols-2" aria-busy="true"><div class="skeleton h-44 xl:col-span-2" /><div class="skeleton h-56" /><div class="skeleton h-56" /></div>
    <EmptyState v-else-if="current?.virtual" :title="`${current.name} has nothing to check`" expression="happy" chest="heartbeat">
      It lives in your browser, so there is no Wi-Fi signal, temperature or storage to keep an eye on. {{ diag.robots.length ? 'Pick another robot at the top to see how that one is doing.' : 'Once a real robot is paired, its health shows up here.' }}
      <template #action><Button as-child class="rounded-xl"><NuxtLink to="/virtual">Open the virtual robot</NuxtLink></Button></template>
    </EmptyState>
    <EmptyState v-else-if="!robot" title="No robot to check on yet" expression="thinking" chest="scan">
      Once a robot is paired, its Wi-Fi signal, memory, storage and temperature show up here, with anything that went wrong.
      <template #action><Button as-child class="rounded-xl"><NuxtLink to="/robots/add">Add a robot</NuxtLink></Button></template>
    </EmptyState>
    <div v-else class="grid gap-6 xl:grid-cols-6">
      <Card class="gap-4 px-6 xl:col-span-6">
        <div class="flex flex-wrap items-center gap-3">
          <h2 class="text-lg font-extrabold" data-no-section>{{ robot.name }}</h2>
          <StatusPill :online="robot.online" />
          <Badge>firmware {{ robot.firmware ?? 'unknown' }}</Badge>
          <Badge v-if="robot.update === 'wifi'" tone="warn">{{ diag.firmware }} is waiting</Badge>
          <Badge v-else-if="robot.update === 'cable'" tone="warn">needs a cable update to {{ diag.firmware }}</Badge>
          <NuxtLink :to="`/robots/${robot.id}`" class="ml-auto text-sm font-semibold text-primary">Open its overview</NuxtLink>
        </div>
        <p v-if="!robot.reportsHealth" class="rounded-xl bg-warn/15 px-4 py-3 text-sm">This robot runs firmware from before 0.10, which reports only its Wi-Fi signal, memory and running time. Storage, temperature, crash reports and its files appear after the update.</p>
        <div class="grid grid-cols-2 gap-3 md:grid-cols-5">
          <div v-for="t in tiles" :key="t.label" class="rounded-2xl bg-background/40 px-4 py-3">
            <p class="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><component :is="t.icon" class="size-4" :class="tone[t.tone]" /> {{ t.label }}</p>
            <p class="mt-1 text-2xl font-extrabold tracking-tight tabular-nums">{{ t.value }}</p>
            <p class="truncate text-xs text-muted-foreground" :title="t.sub">{{ t.sub }}</p>
          </div>
        </div>
      </Card>

      <div class="flex items-center justify-between xl:col-span-6">
        <h2 class="text-lg font-extrabold">Over time</h2>
        <Segmented v-model="hours" :options="spans" size="sm" />
      </div>
      <Card class="gap-2 px-6 xl:col-span-3">
        <h3 class="flex items-center gap-2 font-extrabold"><Wifi class="size-4 text-primary" /> Wi-Fi signal</h3>
        <p class="text-xs text-muted-foreground">In dBm: closer to zero is stronger. Above -70 is comfortable, below -82 speech starts to stutter. {{ late }} late check-in{{ late === 1 ? '' : 's' }} in this period.</p>
        <ChartLine :points="line('rssi')" unit="dBm" />
      </Card>
      <Card class="gap-2 px-6 xl:col-span-3">
        <h3 class="flex items-center gap-2 font-extrabold"><Cpu class="size-4 text-primary" /> Memory free</h3>
        <p class="text-xs text-muted-foreground">A level line is healthy. One that keeps sinking until a restart is a leak worth reporting.</p>
        <ChartLine :points="line('memory', 1024)" :floor="0" :format="(v: number) => (v >= 1024 ? `${(v / 1024).toFixed(1)} MB` : `${Math.round(v)} KB`)" />
      </Card>
      <Card v-if="robot.reportsHealth" class="gap-2 px-6 xl:col-span-3">
        <h3 class="flex items-center gap-2 font-extrabold"><Thermometer class="size-4 text-primary" /> Chip temperature</h3>
        <ChartLine :points="line('temp')" unit="°C" />
      </Card>
      <Card v-if="robot.reportsHealth" class="gap-2 px-6 xl:col-span-3">
        <h3 class="flex items-center gap-2 font-extrabold"><Activity class="size-4 text-primary" /> Longest hiccup</h3>
        <p class="text-xs text-muted-foreground">The longest its face and buttons were held up between check-ins, in milliseconds. A few hundred while it draws or talks is normal.</p>
        <ChartLine :points="line('lag')" :floor="0" unit="ms" />
      </Card>

      <Card class="gap-3 px-6 xl:col-span-3">
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 class="flex items-center gap-2 text-lg font-extrabold whitespace-nowrap"><CircleAlert class="size-5 text-primary" /> What went wrong</h2>
          <div class="flex items-center gap-3 text-xs">
            <label class="flex items-center gap-2 py-1.5 text-muted-foreground"><input v-model="showInfo" type="checkbox" class="size-4"> also restarts and updates</label>
            <button v-if="diag.reports.length" type="button" class="flex items-center gap-1 font-semibold text-muted-foreground hover:text-foreground" @click="clearReports"><Eraser class="size-3.5" /> Clear</button>
          </div>
        </div>
        <p v-if="elsewhere.length" class="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          Also something on
          <Button v-for="r in elsewhere" :key="r.id" variant="outline" size="sm" class="h-7 rounded-full px-2.5 text-xs" @click="pick(r.id)">{{ r.name }} ({{ r.count }})</Button>
        </p>
        <p v-if="!reports.length" class="flex items-center gap-2 rounded-xl bg-background/40 px-4 py-4 text-sm"><CircleCheck class="size-5 text-good" /> Nothing. Crashes, failed updates, weak Wi-Fi and server errors are listed here when they happen.</p>
        <ul v-else class="max-h-[30rem] space-y-1.5 overflow-auto">
          <li v-for="r in reports" :key="r.id" class="rounded-xl bg-background/40 px-3 py-2">
            <button type="button" class="flex w-full items-start gap-2 text-left" @click="open = open === r.id ? null : r.id">
              <component :is="levelIcon[r.level]" class="mt-0.5 size-4 shrink-0" :class="levelTone[r.level]" />
              <span class="min-w-0 flex-1"><span class="block text-sm font-semibold" :class="r.seen ? '' : 'text-foreground'">{{ r.title }}<span v-if="!r.seen" class="ml-2 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">new</span></span><span class="text-xs text-muted-foreground">{{ when(r.createdAt) }}, {{ robotName(r.robotId) }}</span></span>
            </button>
            <pre v-if="open === r.id && r.detail" class="mt-2 max-h-64 overflow-auto rounded-lg bg-[#0d1117] p-3 font-mono text-xs whitespace-pre-wrap text-[#c9d1d9]">{{ r.detail }}</pre>
          </li>
        </ul>
      </Card>

      <Card class="gap-3 px-6 xl:col-span-3">
        <div class="flex items-center justify-between gap-3">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><FolderOpen class="size-5 text-primary" /> Files on the robot</h2>
          <Button size="sm" variant="outline" :disabled="!robot.online || asking === 'list'" @click="listFiles"><component :is="asking === 'list' ? LoaderCircle : RefreshCw" class="size-4" :class="asking === 'list' ? 'animate-spin' : ''" /> {{ robot.files ? 'Look again' : 'Look' }}</Button>
        </div>
        <p class="text-sm text-muted-foreground">Its program, its settings and its crash log, read over Wi-Fi. Passwords are blanked out on the robot before anything is sent.</p>
        <p v-if="!robot.files" class="rounded-xl bg-background/40 px-4 py-4 text-sm text-muted-foreground">{{ robot.online ? 'Press Look to ask the robot what is on it.' : 'The robot is offline.' }}</p>
        <template v-else>
          <p class="text-xs text-muted-foreground">{{ robot.files.files.length }} files, {{ kb(robot.files.free) }} free of {{ kb(robot.files.total) }}. Asked {{ when(robot.files.at) }}.</p>
          <ul class="max-h-72 overflow-auto rounded-xl bg-background/40">
            <li v-for="f in robot.files.files" :key="f.name" class="flex items-center gap-2 border-b border-border/40 px-3 py-1.5 text-sm last:border-0">
              <FileText class="size-4 shrink-0 text-muted-foreground" />
              <button v-if="readable(f.name)" type="button" class="font-mono font-semibold text-primary hover:underline" :disabled="Boolean(asking)" @click="readFile(f.name)">{{ f.name }}</button>
              <span v-else class="font-mono">{{ f.name }}</span>
              <span class="hidden truncate text-xs text-muted-foreground sm:inline">{{ what(f.name) }}</span>
              <LoaderCircle v-if="asking === f.name" class="size-4 animate-spin" />
              <span class="ml-auto text-xs text-muted-foreground tabular-nums">{{ kb(f.size) }}</span>
              <button v-if="/^error(\.old)?\.log$/.test(f.name)" type="button" title="Delete this log" class="text-muted-foreground hover:text-destructive" @click="removeLog(f.name)"><Trash2 class="size-4" /></button>
            </li>
          </ul>
        </template>
        <div v-if="file">
          <p class="mb-1 flex items-center justify-between text-xs text-muted-foreground"><span class="font-mono font-bold text-foreground">{{ file.name }}</span><span>{{ file.cut ? `the last part of ${kb(file.size)}` : kb(file.size) }} <button type="button" class="ml-2 font-semibold hover:text-foreground" @click="file = null">Close</button></span></p>
          <pre class="max-h-80 overflow-auto rounded-xl bg-[#0d1117] p-3 font-mono text-xs whitespace-pre-wrap text-[#c9d1d9]">{{ file.text || '(empty)' }}</pre>
        </div>
      </Card>

      <Card class="gap-3 px-6 xl:col-span-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Server class="size-5 text-primary" /> This server</h2>
        <div class="grid grid-cols-2 gap-3 text-sm md:grid-cols-6">
          <div v-for="[label, value] in [['Version', diag.version], ['Running for', since(diag.server.uptime)], ['Memory used', kb(diag.server.memory)], ['Database', kb(diag.server.dbBytes)], ['Disk free', kb(diag.server.diskFree)], ['Speech service', diag.server.speech ? 'running' : 'not answering']]" :key="label" class="rounded-2xl bg-background/40 px-4 py-3">
            <p class="text-xs font-semibold text-muted-foreground">{{ label }}</p><p class="font-extrabold">{{ value }}</p>
          </div>
        </div>
        <p class="text-xs text-muted-foreground">{{ diag.server.node }} on {{ diag.server.platform }}, time zone {{ diag.server.timeZone }}. The portal's own log: <code class="font-mono">pico-bot logs</code> on the server.</p>
      </Card>
    </div>
  </div>
</template>
