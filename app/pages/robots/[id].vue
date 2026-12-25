<script setup lang="ts">
import { boardName, boards } from '~~/shared/boards'
import { buttonKeys, buttonLabels } from '~~/shared/buttons'
import type { ButtonKey } from '~~/shared/buttons'
import { AlarmClock, ArrowLeft, BellOff, Plus, Stethoscope, Wifi, BrainCircuit, Ear, Hand, LoaderCircle, CircleAlert, CircleCheck, MessageCircle, Pencil, Power, RotateCcw, Send, Target, Trash2, Type, Wand2, Search, Radar } from '@lucide/vue'
import { effectPresets } from '~~/shared/effects'
import { allChestAnimations } from '~~/shared/chest'
import { expressions, faceTheme, faceThemes, gestures } from '~~/shared/face'
import { shellColor, shells } from '~~/shared/shell'
import type { Command, CommandRecord, ConversationRecord, RobotSummary } from '~~/shared/protocol'
import { ago, when } from '~/lib/time'
import { faceLook } from '~~/shared/settings'
import { clockFace, clockFaces, clockPalette } from '~~/shared/clock'
import { reactions } from '~~/shared/reactions'
import { seasonFor } from '~~/shared/seasons'

const route = useRoute()
const id = computed(() => String(route.params.id))
const { settings, save } = useSettings()
const personalities = ref<{ id: string; name: string }[]>([])
onMounted(async () => (personalities.value = (await api<{ id: string; name: string }[]>('/api/personalities')) ?? []))
const robot = ref<RobotSummary | null>(null)
useHead({ title: () => `${robot.value?.name ?? 'Robot'} · Pico-Bot` })
const history = ref<CommandRecord[]>([])
const chats = ref<ConversationRecord[]>([])
type Tab = 'face' | 'chest' | 'speak' | 'move' | 'more' | 'wifi'
const tabKeys: Tab[] = ['face', 'chest', 'speak', 'move', 'more', 'wifi']
// A link can open a tab: /robots/pb-1?tab=wifi
const tab = ref<Tab>(tabKeys.includes(route.query.tab as Tab) ? (route.query.tab as Tab) : 'face')
watch(() => route.query.tab, (t) => tabKeys.includes(t as Tab) && (tab.value = t as Tab))
const activity = ref<'commands' | 'conversations'>('commands')
// Search in what it did and what was said.
const find = ref('')
const findQuery = computed(() => (find.value.trim().length >= 2 ? `&find=${encodeURIComponent(find.value.trim())}` : ''))
const sayText = ref('')
const showText = ref('')
const servo = reactive({ left: 20, right: 20 })
const preview = reactive({ expression: '', chest: '', gesture: null as string | null, thinking: false, clock: false })
const notFound = ref(false)
const fidgets = ref(false)

// What the server knows about this robot's day: ringing, focus, mood.
const { today, refresh: refreshToday } = useToday()
const mine = computed(() => today.value?.robots.find((r) => r.id === id.value))
const tick = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
onMounted(() => (ticker = setInterval(() => (tick.value = Date.now()), 1000)))
onBeforeUnmount(() => clearInterval(ticker))
function left(iso: string) {
  const s = Math.max(0, Math.round((Date.parse(iso) - tick.value) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
async function stopRinging() {
  await api(`/api/robots/${id.value}/stop`, { method: 'POST' })
  refreshToday()
}
async function focus(action: 'start' | 'stop') {
  await api(`/api/robots/${id.value}/focus`, { method: 'POST', body: { action } })
  refreshToday()
}
const askText = ref('')
const asking = ref(false)
const asked = ref<{ heard: string; say: string; silent?: boolean } | null>(null)
const tricks = ['Show me all your faces', 'Draw a heart', 'Count down from ten', 'Breathe with me', 'Tell me a joke', 'Flip a coin', 'How was my day?', 'When is sunset?']
const trick = (t: string) => ask(t)
async function ask(text = askText.value) {
  text = text.trim()
  if (!text || asking.value) return
  asking.value = true
  askText.value = ''
  const r = await api<{ say: string; silent?: boolean }>(`/api/robots/${id.value}/tell`, { method: 'POST', body: { text } })
  if (r) asked.value = { heard: text, ...r }
  asking.value = false
  refreshToday()
}
const voices = ref<{ key: string; name: string; installed: boolean; custom?: boolean }[]>([])
onMounted(async () => (voices.value = ((await $fetch<{ voices: typeof voices.value }>('/api/speech/voices').catch(() => null))?.voices ?? []).filter((v) => v.installed)))

async function load() {
  try {
    robot.value = await $fetch<RobotSummary>(`/api/robots/${id.value}`)
  } catch {
    notFound.value = true
    return
  }
  history.value = (await $fetch<CommandRecord[]>(`/api/robots/${id.value}/commands?limit=60${fidgets.value ? '&fidgets=1' : ''}${findQuery.value}`).catch(() => null)) ?? history.value
  if (activity.value === 'conversations') chats.value = (await $fetch<ConversationRecord[]>(`/api/robots/${id.value}/conversations${findQuery.value ? `?${findQuery.value.slice(1)}` : ''}`).catch(() => null)) ?? chats.value
}
usePoll(load, 2000)
usePoll(refreshToday, 4000)
watch([activity, fidgets], load)
watch(findQuery, load)
async function clearChats() {
  if (!(await confirmIt({ title: `Clear every conversation with ${robot.value?.name}?`, text: 'The AI also forgets what you were just talking about.', yes: 'Clear them', danger: true }))) return
  const r = await api<{ removed: number }>(`/api/history?what=conversations&robotId=${id.value}`, { method: 'DELETE' })
  if (r) {
    chats.value = []
    useToast().good('Conversations cleared.')
  }
}

// The preview follows what the robot says it is doing; right after a button press, it shows the
// new look straight away instead of waiting for the next heartbeat.
const face = computed(() => settings.value?.face)
const look = computed(() => faceLook(face.value, mine.value?.dressed ? { ...robot.value?.overrides, faceTheme: mine.value.dressed.theme } : robot.value?.overrides))
// The "Dresses up" habit puts the Sparkle face on for birthdays and holidays. Said here, because a
// robot that suddenly has other eyes than the ones picked looks like a fault.
async function stopDressingUp() {
  if (!settings.value) return
  const ok = await save('quirks', { ...settings.value.quirks, on: { ...settings.value.quirks.on, dressUp: false } }, true)
  if (ok) {
    await refreshToday()
    useToast().good('Done. It goes back to the face you chose within half a minute.')
  }
}

const anims = computed(() => allChestAnimations(settings.value?.chest.custom ?? []))
const shown = computed(() => {
  const s = robot.value?.state ?? {}
  const thinking = preview.thinking || s.mode === 'thinking' || s.expression === 'neural'
  return {
    expression: preview.expression || (s.expression && !['neural', 'text', 'clock'].includes(s.expression) ? s.expression : (robot.value?.overrides.idleExpression as string) || face.value?.idleExpression || 'neutral'),
    // Nothing reported (it is off): its own resting face and chest, not the shared ones.
    chest: preview.chest || s.chest || (robot.value?.overrides.idleAnimation as string) || settings.value?.chest.idleAnimation || 'heartbeat',
    thinking,
  }
})
// While the robot rests it shows its clock (or weather) face, and so does the picture here, with the
// same weather the robot gets ("no weather" until a place is set).
const { live: liveWeather } = useWeather()
const clockShown = computed(() => {
  const c = settings.value?.clock
  const s = robot.value?.state ?? {}
  if (!c || preview.expression || preview.thinking || !(s.expression === 'clock' || preview.clock)) return null
  const key = (robot.value?.overrides.clockFace as string) || c.face
  return { face: key, colors: clockPalette(key, c.matchFace, look.value), options: c, timeZone: c.timeZone, weather: liveWeather.value }
})
let resetPreview: ReturnType<typeof setTimeout> | undefined
function hold() {
  clearTimeout(resetPreview)
  resetPreview = setTimeout(() => Object.assign(preview, { expression: '', chest: '', thinking: false, clock: false }), 4500)
}

// Wi-Fi networks it remembers, updating over Wi-Fi, and the self-test (firmware 0.8 and later).
const serverFirmware = ref('')
onMounted(async () => (serverFirmware.value = (await api<{ version: string }>('/api/firmware/meta'))?.version ?? ''))
const canManage = computed(() => {
  const [major = 0, minor = 0] = (robot.value?.firmware ?? '0').split('.').map(Number)
  return robot.value?.firmware === 'sim' || major > 0 || minor >= 8
})
// A presence sensor, a volume knob and touch buttons, added after the robot was built: it is told the pins and restarts.
const canFit = computed(() => {
  const [major = 0, minor = 0] = (robot.value?.firmware ?? '0').split('.').map(Number)
  return robot.value?.firmware === 'sim' || major > 0 || minor >= 9
})
// The touch buttons came with 0.15.
const canButtons = computed(() => {
  const [major = 0, minor = 0] = (robot.value?.firmware ?? '0').split('.').map(Number)
  return robot.value?.firmware === 'sim' || major > 0 || minor >= 15
})
// Three crashes in a row: it reports mode "rescue" and does nothing but update or restart.
const rescue = computed(() => Boolean(robot.value?.online && robot.value.state.mode === 'rescue'))
// Testing one part at a time, with what it measured sent back, came after 0.10.0. An older robot
// would run the whole self-test whichever part was asked for, and say nothing afterwards.
const canTestParts = computed(() => {
  const [major = 0, minor = 0, patch = 0] = (robot.value?.firmware ?? '0').split('.').map(Number)
  return robot.value?.firmware === 'sim' || major > 0 || minor > 10 || (minor === 10 && patch > 0)
})
const testParts = computed(() => {
  const c = caps.value
  const has = (key: string) => c[key] === undefined || (Boolean(c[key]) && c[key] !== 'none')
  return [
    { part: 'screen' as const, label: 'Screen', show: true },
    { part: 'chest' as const, label: 'Chest lights', show: has('matrix') },
    { part: 'speaker' as const, label: 'Speaker', show: has('audio') },
    { part: 'mic' as const, label: 'Microphone', show: has('audio') },
    { part: 'arms' as const, label: 'Arms', show: has('servos') },
    { part: 'sensor' as const, label: 'Presence sensor', show: has('presence') },
    { part: 'knob' as const, label: 'Volume knob', show: has('knob') },
    { part: 'touch' as const, label: 'Touch', show: has('touch') },
    { part: 'buttons' as const, label: 'Touch buttons', show: has('buttons') },
    { part: 'button' as const, label: 'Talk button', show: has('button') },
  ].filter((x) => x.show)
})
interface TestNote { id: number; robotId: string | null; level: string; title: string; detail: string | null; createdAt: string }
const testing = ref<{ what: string; since: number } | null>(null)
const testNotes = ref<TestNote[]>([])
async function selftest(part?: (typeof testParts.value)[number]['part'], label = 'everything') {
  if (!(await send(part ? { type: 'selftest', part } : { type: 'selftest' }))) return
  if (!canTestParts.value || !robot.value?.online) return
  testing.value = { what: label, since: Date.now() }
  testNotes.value = []
}
// What it found lands with the robot's other notes; the ones from this test are shown here.
usePoll(async () => {
  const t = testing.value
  if (!t) return
  // A minute and a half is plenty: after that, what is shown stays and the looking stops.
  if (Date.now() - t.since > 90_000) {
    if (!testNotes.value.length) testing.value = null
    return
  }
  const d = await $fetch<{ reports: TestNote[] }>('/api/diagnostics').catch(() => null)
  const found = (d?.reports ?? []).filter((r) => r.robotId === id.value && /: (Self-test|Check-up)/.test(r.title) && Date.parse(r.createdAt) >= t.since - 2000)
  if (found.length) testNotes.value = found.map((r) => ({ ...r, title: r.title.replace(/^.*?: (Self-test|Check-up)(: )?/, '') }))
}, 2000)
const testWaiting = computed(() => Boolean(testing.value && !testNotes.value.length))
const fit = reactive({ presence: false, knob: false, presence_pin: 1, enc_clk: 6, enc_dt: 47, enc_sw: 2, enc_reverse: false, buttons: false, btn: { left: 43, center: 44, right: 0 } as Record<ButtonKey, number>, high: { left: false, center: false, right: true } as Record<ButtonKey, boolean> })
const fitReady = ref(false)
watch(robot, (r) => {
  if (!r || fitReady.value) return
  fitReady.value = true
  const pins = boards.find((b) => b.key === r.board)?.pins
  if (pins) Object.assign(fit, { presence_pin: pins.presence_pin ?? 1, enc_clk: pins.enc_clk ?? 6, enc_dt: pins.enc_dt ?? 47, enc_sw: pins.enc_sw ?? 2 })
  fit.presence = Boolean(r.capabilities.presence)
  fit.knob = Boolean(r.capabilities.knob)
  // The pins its buttons are on now, or the usual ones for its board.
  const now = r.capabilities.buttons as Partial<Record<ButtonKey, number>> | false | undefined
  const high = (r.capabilities.buttonsHigh as string[] | undefined) ?? []
  fit.buttons = Boolean(now)
  for (const k of buttonKeys) {
    fit.btn[k] = now ? (now[k] ?? -1) : (pins?.[`btn_${k}`] ?? fit.btn[k])
    fit.high[k] = now ? high.includes(k) : fit.btn[k] === 0
  }
}, { immediate: true })
const fitting = ref(false)
async function saveParts() {
  if (!(await confirmIt({ title: `Restart ${robot.value?.name} with the new pins?`, text: 'It is back in about half a minute.', yes: 'Send and restart' }))) return
  fitting.value = true
  const r = await api(`/api/robots/${id.value}/parts`, { method: 'POST', body: { presence_pin: fit.presence ? fit.presence_pin : -1, enc_clk: fit.knob ? fit.enc_clk : -1, enc_dt: fit.knob ? fit.enc_dt : -1, enc_sw: fit.knob ? fit.enc_sw : -1, enc_reverse: fit.enc_reverse, ...(canButtons.value ? { ...Object.fromEntries(buttonKeys.map((k) => [`btn_${k}`, fit.buttons ? fit.btn[k] : -1])), btn_high: buttonKeys.filter((k) => fit.high[k]) } : {}) } })
  fitting.value = false
  if (r) useToast().good('Sent. It restarts and is back in half a minute.')
}
const newNet = reactive({ ssid: '', password: '' })
async function addNetwork() {
  if (!newNet.ssid.trim()) return
  if (await send({ type: 'wifi', ssid: newNet.ssid.trim(), password: newNet.password })) {
    useToast().good(`Sent. It will remember “${newNet.ssid.trim()}” for the next place you plug it in.`)
    Object.assign(newNet, { ssid: '', password: '' })
  }
}

async function send(command: Command, quiet = false) {
  const done = await api<CommandRecord>(`/api/robots/${id.value}/commands`, { method: 'POST', body: command })
  if (done) {
    history.value = [done, ...history.value]
    if (!quiet && !robot.value?.online) useToast().show('Queued. The robot is offline, so it will do this when it comes back (within 5 minutes).')
  }
  return done
}
function face_(name: string) {
  preview.expression = name
  preview.thinking = false
  hold()
  send({ type: 'expression', name: name as never, seconds: 8 })
}
function chest(name: string) {
  preview.chest = name
  hold()
  send({ type: 'chest', name: name as never, seconds: 10 })
}
// A reaction: its face, chest and arms together. The robot plays it by itself; the picture here plays along.
const robotPreview = useTemplateRef<{ react: (name: string) => void }>('robotPreview')
function react(name: string) {
  preview.expression = preview.chest = ''
  robotPreview.value?.react(name)
  send({ type: 'react', name: name as never })
}
const wearing = computed(() => {
  const now = new Date()
  return face.value ? seasonFor(face.value.seasonal, now.getMonth() + 1, now.getDate()) : null
})
function gesture(name: string) {
  preview.gesture = null
  nextTick(() => (preview.gesture = name))
  send({ type: 'gesture', name: name as never })
}
async function say() {
  if (!sayText.value.trim()) return
  preview.chest = 'speaking'
  hold()
  if (await send({ type: 'say', text: sayText.value.trim() })) sayText.value = ''
}

const editing = ref(false)
const newName = ref('')
async function rename() {
  const r = await api<RobotSummary>(`/api/robots/${id.value}`, { method: 'PATCH', body: { name: newName.value } })
  if (r) robot.value = r
  editing.value = false
}
async function saveOverrides(patch: Record<string, unknown>) {
  const merged: Record<string, unknown> = { ...(robot.value?.overrides ?? {}), ...patch }
  const overrides = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== '' && v !== null))
  const r = await api<RobotSummary>(`/api/robots/${id.value}`, { method: 'PATCH', body: { overrides } })
  if (r) {
    robot.value = r
    useToast().good('Saved for this robot.')
  }
}
const removeOpen = ref(false)
async function remove() {
  if (await api(`/api/robots/${id.value}`, { method: 'DELETE' })) {
    useToast().good(robot.value?.virtual ? 'Removed. Switch it on again from the Virtual robot page whenever you like.' : 'Removed. Switch the robot off and on to pair it again.')
    await navigateTo('/')
  }
}

const modeWords: Record<string, string> = { idle: 'awake', listening: 'listening', thinking: 'thinking', speaking: 'talking', sleeping: 'asleep', clock: 'resting', rescue: 'in rescue mode' }
const tabs = [
  { value: 'face' as const, label: 'Face' },
  { value: 'chest' as const, label: 'Chest' },
  { value: 'speak' as const, label: 'Speak' },
  { value: 'move' as const, label: 'Move' },
  { value: 'more' as const, label: 'More' },
  { value: 'wifi' as const, label: 'Wi-Fi & update' },
]
const statusTone: Record<string, string> = { done: 'bg-good/15 text-good', failed: 'bg-destructive/15 text-destructive', queued: 'bg-warn/20', sent: 'bg-primary/15 text-primary', expired: 'bg-muted text-muted-foreground' }
const caps = computed(() => robot.value?.capabilities ?? {})
const mono = computed(() => (caps.value.matrix ?? settings.value?.chest.driver) === 'max7219')
const eyeOverride = ref('')
watch(robot, (r) => {
  if (r && !eyeOverride.value) eyeOverride.value = (r.overrides.eyeColor as string) ?? ''
})
</script>

<template>
  <div v-if="notFound" class="mx-auto max-w-md py-16 text-center">
    <div class="mx-auto w-fit"><RobotPreview :size="150" expression="confused" chest="thinking" /></div>
    <h1 class="mt-6 text-2xl font-extrabold">That robot isn't here</h1>
    <p class="mt-1 text-muted-foreground">It may have been removed. If it is still switched on, it shows a new code and waits to be paired again.</p>
    <div class="mt-6 flex justify-center gap-3">
      <Button as-child class="rounded-xl"><NuxtLink to="/">Back to my robots</NuxtLink></Button>
      <Button as-child variant="outline" class="rounded-xl"><NuxtLink to="/robots/add">Add a robot</NuxtLink></Button>
    </div>
  </div>
  <div v-else-if="!robot" class="grid gap-6 lg:grid-cols-[minmax(0,380px)_1fr]" aria-busy="true" aria-label="Loading the robot">
    <div class="skeleton h-96" />
    <div class="space-y-6"><div class="skeleton h-64" /><div class="skeleton h-72" /></div>
  </div>
  <div v-else>
    <NuxtLink to="/" class="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft class="size-4" /> My robots</NuxtLink>
    <p v-if="robot.virtual" class="mb-5 rounded-2xl border border-primary/40 bg-primary/10 px-5 py-3 text-sm">
      <span class="font-bold">This one is virtual.</span> It lives in a browser window and is kept out of stats, updates and the check-up. Everything you send from here shows on <NuxtLink to="/virtual" class="font-bold text-primary">the Virtual robot page</NuxtLink>.
    </p>
    <RobotRescueCard v-else-if="rescue" :robot-id="robot.id" :name="robot.name" class="mb-5" />
    <RobotUpdateCard v-else-if="tab !== 'wifi'" :robot-id="robot.id" class="mb-5" />

    <div class="grid gap-6 lg:grid-cols-[minmax(0,380px)_1fr]">
      <!-- Live robot -->
      <div class="space-y-4 lg:sticky lg:top-8 lg:self-start">
        <Card class="hero-gradient items-center gap-3 px-6">
          <div class="flex w-full items-center justify-between">
            <div v-if="!editing" class="flex items-center gap-2">
              <h1 class="text-2xl font-extrabold">{{ robot.name }}</h1>
              <button type="button" class="text-muted-foreground hover:text-foreground" aria-label="Rename" @click="(editing = true), (newName = robot.name)"><Pencil class="size-4" /></button>
            </div>
            <form v-else class="flex gap-2" @submit.prevent="rename">
              <Input v-model="newName" maxlength="40" class="h-8" />
              <Button size="sm" type="submit">Save</Button>
            </form>
            <StatusPill :online="robot.online" />
          </div>
          <RobotPreview
            ref="robotPreview"
            :size="260"
            :speaking="robot.online && robot.state.mode === 'speaking'"
            :hearing="robot.online && robot.state.mode === 'listening'"
            :talking-mouth="face?.talkingMouth"
            :talk-with-arms="Boolean(caps.servos) && settings?.motion.talkWithArms"
            :season="caps.life ? wearing : null"
            :expression="shown.expression"
            :chest="shown.chest"
            :thinking="shown.thinking"
            :gesture="preview.gesture"
            :look="look"
            :shell="(robot.overrides.shell as string) ?? face?.shell"
            :mono="mono"
            :offline="!robot.online"
            :clock="rescue ? null : clockShown"
            :text="rescue ? ['RESCUE', 'MODE'] : null"
          />
          <p class="text-center text-xs text-muted-foreground">
            {{ robot.online ? `Live · ${modeWords[robot.state.mode ?? 'idle'] ?? robot.state.mode}` : `Offline · last seen ${ago(robot.lastSeen)}` }}<template v-if="mine && !rescue"> · feeling {{ mine.mood.label }} {{ mine.mood.emoji }}</template>
          </p>
          <p v-if="mine?.dressed && !rescue" class="flex w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl bg-background/60 px-4 py-2 text-center text-xs">
            <span>Dressed up for {{ mine.dressed.why }}: wearing the {{ faceTheme(mine.dressed.theme).label }} face today.</span>
            <Button size="sm" variant="outline" class="h-7 rounded-full" @click="stopDressingUp">Stop dressing up</Button>
          </p>
          <Button v-if="mine?.ringing" variant="destructive" class="w-full rounded-xl" @click="stopRinging"><BellOff /> Stop ringing</Button>
          <div v-if="mine?.focus" class="flex w-full items-center gap-3 rounded-2xl bg-background/60 px-4 py-2.5 text-sm">
            <Target class="size-4 text-primary" />
            <span class="flex-1 font-bold">{{ mine.focus.phase === 'focus' ? 'Focus session' : 'Break' }} · <span class="font-mono tabular-nums">{{ left(mine.focus.endsAt) }}</span></span>
            <Button size="sm" variant="outline" class="rounded-full" @click="focus('stop')">Stop</Button>
          </div>
        </Card>
        <Card class="gap-0 px-5 py-4 text-sm">
          <dl class="grid grid-cols-2 gap-x-4 gap-y-3">
            <div><dt class="text-xs text-muted-foreground">Last active</dt><dd class="font-bold">{{ ago(robot.lastActive) }}</dd></div>
            <div><dt class="text-xs text-muted-foreground">Last online</dt><dd class="font-bold">{{ robot.online ? 'Now' : ago(robot.lastSeen) }}</dd></div>
            <div><dt class="text-xs text-muted-foreground">Board</dt><dd class="font-bold">{{ boardName(robot.board) ?? '–' }}</dd></div>
            <div><dt class="text-xs text-muted-foreground">Firmware</dt><dd class="font-bold">{{ robot.firmware ?? '–' }}</dd></div>
            <div><dt class="text-xs text-muted-foreground">Address</dt><dd class="font-mono text-xs font-bold">{{ robot.ip ?? '–' }}</dd></div>
            <div><dt class="text-xs text-muted-foreground">Wi-Fi signal</dt><dd class="font-bold">{{ robot.state.rssi ? `${robot.state.rssi} dBm` : '–' }}</dd></div>
            <div><dt class="text-xs text-muted-foreground">Free memory</dt><dd class="font-bold">{{ robot.state.freeMemory ? `${Math.round(robot.state.freeMemory / 1024)} KB` : '–' }}</dd></div>
            <div><dt class="text-xs text-muted-foreground">Paired since</dt><dd class="font-bold">{{ ago(robot.firstSeen) }}</dd></div>
          </dl>
          <div class="mt-4 flex flex-wrap gap-1.5">
            <Badge :tone="caps.audio ? 'good' : 'neutral'">{{ caps.audio ? 'Mic + speaker' : 'No audio' }}</Badge>
            <Badge :tone="caps.servos ? 'good' : 'neutral'">{{ caps.servos ? 'Servos' : 'No servos' }}</Badge>
            <Badge :tone="caps.touch && caps.touch !== 'none' ? 'good' : 'neutral'">{{ caps.touch && caps.touch !== 'none' ? 'Touch' : 'No touch' }}</Badge>
            <Badge v-if="caps.presence" :tone="robot.state.present ? 'good' : 'neutral'">{{ robot.state.present ? 'Someone is there' : 'Nobody there' }}</Badge>
            <Badge v-if="caps.knob" tone="good">Volume knob</Badge>
            <Badge v-if="caps.buttons" tone="good">Touch buttons</Badge>
            <Badge v-if="caps.matrix" tone="brand">{{ caps.matrix === 'ws2812' ? 'Colour matrix' : caps.matrix === 'none' ? 'No matrix' : 'MAX7219 matrix' }}</Badge>
          </div>
        </Card>
      </div>

      <!-- Controls + activity -->
      <div class="min-w-0 space-y-6">
        <Card class="gap-5 px-5 sm:px-6">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="text-lg font-extrabold">Play with {{ robot.name }}</h2>
            <Segmented v-model="tab" :options="tabs" size="sm" />
          </div>

          <div v-if="tab === 'face'" class="grid grid-cols-4 gap-2 sm:gap-3 xl:grid-cols-8">
            <button
              v-for="e in expressions"
              :key="e.key"
              type="button"
              class="group flex flex-col items-center gap-1.5 rounded-2xl border bg-background/40 px-1 py-2.5 transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md"
              :class="shown.expression === e.key && !shown.thinking && 'border-primary ring-2 ring-primary/30'"
              @click="face_(e.key)"
            >
              <div class="size-12 overflow-hidden rounded-full sm:size-14"><RobotFace :expression="e.key" :look="look" :look-around="false" :blink-every="0" still /></div>
              <span class="truncate text-[11px] font-bold">{{ e.label }}</span>
            </button>
          </div>

          <div v-else-if="tab === 'chest'" class="grid grid-cols-3 gap-3 sm:grid-cols-5">
            <button
              v-for="a in anims"
              :key="a.key"
              type="button"
              class="flex flex-col items-center gap-2 rounded-2xl border bg-background/40 p-3 transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md"
              :class="shown.chest === a.key && 'border-primary ring-2 ring-primary/30'"
              @click="chest(a.key)"
            >
              <div class="rounded-lg bg-[#17181c] p-1.5"><ChestMatrix :animation="a.key" :dot="5" :mono="mono" :color="settings?.chest.colors[a.key]" /></div>
              <span class="text-xs font-bold">{{ a.label }}</span>
            </button>
          </div>

          <div v-else-if="tab === 'speak'" class="space-y-4">
            <div>
              <p class="mb-1.5 text-sm font-bold">Talk to it</p>
              <form class="flex gap-2" @submit.prevent="ask()">
                <Input v-model="askText" placeholder="Type what you would say: “what's the weather?”, “set a timer for five minutes”" maxlength="400" class="h-11" aria-label="Talk to the robot" />
                <Button type="submit" size="lg" class="h-11" :disabled="asking || !askText.trim()"><LoaderCircle v-if="asking" class="animate-spin" /><MessageCircle v-else /> Ask</Button>
              </form>
              <div v-if="asked" class="mt-2 rounded-2xl bg-muted/60 px-4 py-3 text-sm" aria-live="polite">
                <p class="text-muted-foreground">“{{ asked.heard }}”</p>
                <p class="mt-1 font-semibold">{{ asked.say }}</p>
                <p v-if="asked.silent" class="mt-1 text-xs text-muted-foreground">It is muted, so it showed this on its chest.</p>
              </div>
              <div class="mt-2 flex flex-wrap gap-1.5" aria-label="Party tricks">
                <Button v-for="t in tricks" :key="t" variant="outline" size="sm" class="rounded-full" :disabled="asking" @click="trick(t)">{{ t }}</Button>
              </div>
              <p class="mt-1.5 text-xs text-muted-foreground">Handy until the microphone is fitted: it answers exactly as if it had heard you. The buttons are a few party tricks to try.</p>
            </div>
            <p class="border-t pt-4 text-sm font-bold">Make it say something</p>
            <form class="flex gap-2" @submit.prevent="say">
              <Input v-model="sayText" placeholder="Type something for the robot to say…" maxlength="1000" class="h-11" />
              <Button type="submit" size="lg" class="h-11" variant="secondary" :disabled="!sayText.trim()"><Send /> Say it</Button>
            </form>
            <div class="flex flex-wrap gap-2">
              <Button v-for="s in ['Hello! Nice to see you.', 'Time for a break!', 'You\'re doing great.', 'Good night!']" :key="s" variant="outline" size="sm" class="rounded-full" @click="(sayText = s), say()">{{ s }}</Button>
            </div>
            <div class="flex flex-wrap gap-2 border-t pt-4">
              <Button variant="secondary" :disabled="!caps.audio" @click="send({ type: 'listen' })"><Ear /> Listen now</Button>
              <p class="self-center text-xs text-muted-foreground">Starts a conversation, as if you pressed its talk button.</p>
            </div>
          </div>

          <div v-else-if="tab === 'move'" class="space-y-5">
            <p v-if="!caps.servos" class="rounded-xl bg-warn/15 px-4 py-3 text-sm">This robot was built without servos, so these only move the preview. Turn on "Servos" on Build & flash once they're fitted.</p>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Button v-for="g in gestures.filter((g) => g.key !== 'none')" :key="g.key" variant="outline" class="h-11 rounded-xl" @click="gesture(g.key)"><Hand class="size-4" /> {{ g.label }}</Button>
            </div>
            <div v-if="caps.life" class="border-t pt-4">
              <p class="text-sm font-bold">Reactions</p>
              <p class="mt-0.5 mb-2 text-xs text-muted-foreground">Its face, chest and arms doing one thing together.</p>
              <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Button v-for="r in reactions" :key="r.key" variant="outline" class="h-11 justify-start rounded-xl" :title="r.blurb" @click="react(r.key)"><span aria-hidden="true">{{ r.emoji }}</span> {{ r.label }}</Button>
              </div>
            </div>
            <div class="grid gap-4 border-t pt-4 sm:grid-cols-2">
              <Field v-for="(label, key) in { left: 'Left arm', right: 'Right arm' }" :key="key" :label="`${label}: ${servo[key]}°`">
                <input v-model.number="servo[key]" type="range" min="0" max="180" class="w-full" @change="send({ type: 'servo', [key]: servo[key] } as Command, true)" />
              </Field>
            </div>
          </div>

          <div v-else-if="tab === 'wifi'" class="space-y-5">
            <RobotUpdateCard :robot-id="robot.id" always />
            <div>
              <p class="text-sm font-bold"><Wifi class="mr-1 inline size-4 text-primary" />Wi-Fi networks</p>
              <p class="mt-1 text-xs text-muted-foreground">
                On now: <strong class="text-foreground">{{ robot.state.ssid ?? 'not known' }}</strong>. It joins the strongest network it remembers, so add the one at the office before you take it there.
              </p>
              <ul v-if="robot.state.networks?.length" class="mt-3 space-y-1.5">
                <li v-for="n in robot.state.networks" :key="n" class="flex items-center justify-between gap-2 rounded-xl border bg-background/40 px-3 py-2 text-sm">
                  <span class="truncate font-semibold">{{ n }} <Badge v-if="n === robot.state.ssid" tone="good" class="ml-1 text-[10px]">on now</Badge></span>
                  <Button v-if="n !== robot.state.ssid" variant="ghost" size="sm" :disabled="!canManage" @click="send({ type: 'wifi', forget: n })"><Trash2 /> Forget</Button>
                </li>
              </ul>
              <form class="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" @submit.prevent="addNetwork">
                <Input v-model="newNet.ssid" maxlength="32" placeholder="Network name" aria-label="Network name" autocomplete="off" />
                <Input v-model="newNet.password" type="password" maxlength="64" placeholder="Password" aria-label="Wi-Fi password" autocomplete="new-password" />
                <Button type="submit" variant="secondary" :disabled="!canManage || !newNet.ssid.trim()"><Plus /> Remember</Button>
              </form>
            </div>
            <div class="rounded-2xl bg-muted/50 p-4 text-sm">
              <p class="font-bold">Somewhere new, and you didn't add its Wi-Fi first?</p>
              <ol class="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>Plug the robot in. After about a minute without a network it knows, its face shows a QR code and it opens its own Wi-Fi, called <strong class="text-foreground">Pico-Bot-Setup</strong>.</li>
                <li>Join that with your phone (scan the code, or pick it in your Wi-Fi list). A page opens by itself; if not, go to <strong class="text-foreground">192.168.4.1</strong>.</li>
                <li>Pick the Wi-Fi there, type its password, and save. The robot joins it and remembers it.</li>
              </ol>
              <p class="mt-2 text-xs text-muted-foreground">Away from this server it keeps its face, its clock and its settings; talking and everything else comes back when it can reach the server again. The same page can point it at a server at another address.</p>
            </div>
            <div class="rounded-2xl border px-4 py-4">
              <p class="flex items-center gap-2 font-bold"><Stethoscope class="size-4 text-primary" /> Test its parts</p>
              <p class="mt-1 text-sm text-muted-foreground">It shows or plays something on each part in turn: colours on the screen, the whole chest, a few notes, both arms. Watch the robot while it runs.</p>
              <div class="mt-3 flex flex-wrap items-center gap-2">
                <Button variant="secondary" class="rounded-xl" :disabled="!canManage || rescue || testWaiting" @click="selftest()"><LoaderCircle v-if="testWaiting && testing?.what === 'everything'" class="animate-spin" /><Stethoscope v-else /> Test everything</Button>
                <template v-if="canTestParts">
                  <span class="text-xs text-muted-foreground">or just one:</span>
                  <Button v-for="t in testParts" :key="t.part" variant="outline" size="sm" class="rounded-full" :disabled="rescue || testWaiting" @click="selftest(t.part, t.label)"><LoaderCircle v-if="testWaiting && testing?.what === t.label" class="animate-spin" />{{ t.label }}</Button>
                </template>
              </div>
              <p v-if="canManage && !canTestParts" class="mt-2 text-xs text-muted-foreground">After its next update it can test one part at a time and tell you what it measured.</p>
              <div v-if="testing" class="mt-3 rounded-xl bg-muted/50 px-3 py-2.5 text-sm" role="status">
                <p v-if="testWaiting" class="text-muted-foreground">Testing {{ testing.what === 'everything' ? 'every part' : `the ${testing.what.toLowerCase()}` }}. What it finds shows up here in a moment.</p>
                <ul v-else class="space-y-1.5">
                  <li v-for="n in testNotes" :key="n.id" class="flex items-start gap-2">
                    <CircleAlert v-if="n.level !== 'info'" class="mt-0.5 size-4 shrink-0 text-warn-text" /><CircleCheck v-else class="mt-0.5 size-4 shrink-0 text-good" />
                    <span><b v-if="n.title" class="first-letter:uppercase">{{ n.title }}. </b><b v-else>Done. </b><span class="inline-block first-letter:uppercase">{{ n.detail }}</span></span>
                  </li>
                </ul>
              </div>
              <p class="mt-3 text-xs text-muted-foreground">Only you can tell whether the screen, lights and sound looked right. For memory, signal and its files, see <NuxtLink to="/diagnostics" class="font-semibold text-primary">Diagnostics</NuxtLink>.</p>
            </div>

            <div class="rounded-2xl border px-4 py-4">
              <p class="flex items-center gap-2 font-bold"><Radar class="size-4 text-primary" /> Presence sensor, volume knob and touch buttons</p>
              <p class="mt-1 text-sm text-muted-foreground">Fitted one after the robot was built? Say which pins it is on and the robot restarts to use it. No cable, no new files.</p>
              <p v-if="!canFit" class="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">Update the robot to 0.9 first, with the button above.</p>
              <div class="mt-3 grid gap-4 sm:grid-cols-2">
                <div class="space-y-2">
                  <Field label="Presence sensor (RD-04)" hint="VIN to 3V3, GND to GND, OUT to this pin." inline><Switch v-model="fit.presence" aria-label="Presence sensor fitted" /></Field>
                  <Field v-if="fit.presence" label="OUT pin" for="fit-presence"><Input id="fit-presence" v-model.number="fit.presence_pin" type="number" min="0" max="48" class="w-24" /></Field>
                </div>
                <div class="space-y-2">
                  <Field label="Volume knob (KY-040)" hint="+ to 3V3 (not 5 V), GND to GND." inline><Switch v-model="fit.knob" aria-label="Volume knob fitted" /></Field>
                  <div v-if="fit.knob" class="flex flex-wrap gap-2">
                    <Field label="CLK" for="fit-clk"><Input id="fit-clk" v-model.number="fit.enc_clk" type="number" min="0" max="48" class="w-20" /></Field>
                    <Field label="DT" for="fit-dt"><Input id="fit-dt" v-model.number="fit.enc_dt" type="number" min="0" max="48" class="w-20" /></Field>
                    <Field label="SW" for="fit-sw"><Input id="fit-sw" v-model.number="fit.enc_sw" type="number" min="-1" max="48" class="w-20" /></Field>
                  </div>
                  <Field v-if="fit.knob" label="Turning it the wrong way round?" hint="Swaps louder and quieter." inline><Switch v-model="fit.enc_reverse" aria-label="Reverse the knob" /></Field>
                </div>
              </div>
              <div class="mt-4 space-y-2">
                <Field label="Touch buttons (three TTP223)" hint="VCC to 3V3, GND to GND, I/O to these pins. Left and right as you look at it; -1 for one that isn't there." inline><Switch v-model="fit.buttons" :disabled="!canButtons" aria-label="Touch buttons fitted" /></Field>
                <p v-if="!canButtons" class="text-xs text-muted-foreground">They need the 0.15 update first.</p>
                <div v-if="fit.buttons" class="flex flex-wrap gap-x-6 gap-y-3">
                  <div v-for="k in buttonKeys" :key="k" class="flex items-end gap-3">
                    <Field :label="`${buttonLabels[k]} pin`" :for="`fit-btn-${k}`"><Input :id="`fit-btn-${k}`" v-model.number="fit.btn[k]" type="number" min="-1" max="48" class="w-20" /></Field>
                    <label class="flex h-9 items-center gap-2 text-xs font-semibold"><Switch v-model="fit.high[k]" :aria-label="`${buttonLabels[k]} button rests high`" /> Rests high</label>
                  </div>
                </div>
                <p v-if="fit.buttons" class="text-xs text-pretty text-muted-foreground">“Rests high” is off for a TTP223 as it is sold, and on when its AHLB pad (usually marked A) is bridged. A button on IO0 must rest high, or the board won't start. What they do is on the <NuxtLink to="/buttons" class="font-semibold text-primary">Buttons</NuxtLink> page.</p>
              </div>
              <Button class="mt-3 rounded-xl" variant="secondary" :disabled="!canFit || fitting || !robot.online" @click="saveParts"><LoaderCircle v-if="fitting" class="animate-spin" /> Save and restart the robot</Button>
            </div>
          </div>

          <div v-else class="grid gap-3 sm:grid-cols-2">
            <Button variant="outline" class="h-12 justify-start rounded-xl" @click="(preview.thinking = true), hold(), send({ type: 'thinking', on: true })"><BrainCircuit /> Show the thinking animation</Button>
            <Button variant="outline" class="h-12 justify-start rounded-xl" @click="send({ type: 'thinking', on: false })"><RotateCcw /> Back to normal</Button>
            <Button variant="outline" class="h-12 justify-start rounded-xl" @click="(preview.clock = true), (preview.expression = ''), hold(), send({ type: 'clock', on: true, seconds: 15 })"><AlarmClock /> Show the resting face for a bit</Button>
            <Button variant="outline" class="h-12 justify-start rounded-xl" @click="send({ type: 'clock', on: false })"><RotateCcw /> Back to the eyes</Button>
            <Button variant="outline" class="h-12 justify-start rounded-xl" @click="focus(mine?.focus ? 'stop' : 'start')"><Target /> {{ mine?.focus ? 'Stop the focus session' : `Start a ${settings?.day.focusMinutes ?? 25} minute focus session` }}</Button>
            <Button variant="outline" class="h-12 justify-start rounded-xl" @click="ask('what did I miss')"><BellOff /> Tell me what I missed</Button>
            <Button variant="outline" class="h-12 justify-start rounded-xl" @click="(preview.gesture = 'wave'), send({ type: 'identify' })"><Wand2 /> Identify (wave and beep)</Button>
            <Button variant="outline" class="h-12 justify-start rounded-xl" @click="send({ type: 'reboot' })"><Power /> Restart the robot</Button>
            <form class="flex gap-2 sm:col-span-2" @submit.prevent="showText.trim() && send({ type: 'text', text: showText.trim(), seconds: 6 })">
              <Input v-model="showText" maxlength="7" placeholder="Short text for its face (7 letters)" class="h-11" />
              <Button type="submit" variant="secondary" class="h-11"><Type /> Show</Button>
            </form>
          </div>
        </Card>

        <RobotSpeedTest :robot-id="robot.id" :name="robot.name" :online="robot.online" :fg="look.eyeColor" :bg="look.backgroundColor" :accent="look.accentColor" />

        <!-- Activity -->
        <Card class="gap-4 px-5 sm:px-6">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="text-lg font-extrabold">Activity</h2>
            <div class="flex flex-wrap items-center gap-3">
              <label v-if="activity === 'commands'" class="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Switch v-model="fidgets" aria-label="Show fidgets" /> Fidgets too</label>
              <Segmented v-model="activity" size="sm" :options="[{ value: 'commands', label: 'Commands' }, { value: 'conversations', label: 'Conversations' }]" />
            </div>
          </div>
          <div class="flex items-center gap-2">
            <div class="relative flex-1">
              <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input v-model="find" type="search" class="pl-9" :placeholder="activity === 'commands' ? 'Search what it did: timer, weather, say…' : 'Search what was said'" aria-label="Search the activity" />
            </div>
            <Button v-if="activity === 'conversations' && chats.length && !find" variant="outline" size="sm" @click="clearChats">Clear</Button>
          </div>
          <div v-if="activity === 'commands'" class="-mx-2 max-h-[28rem] overflow-y-auto">
            <p v-if="!history.length" class="px-2 py-6 text-center text-sm text-muted-foreground">{{ find ? `Nothing matches “${find}”.` : 'Nothing yet. Press a face above to send the first command.' }}</p>
            <div v-for="c in history" :key="c.id" class="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-muted/50">
              <span class="w-16 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-bold capitalize" :class="statusTone[c.status]">{{ c.status }}</span>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-semibold">{{ c.summary }}</p>
                <p v-if="c.error" class="truncate text-xs text-destructive">{{ c.error }}</p>
              </div>
              <span class="hidden shrink-0 text-xs text-muted-foreground sm:block">{{ c.source === 'portal' ? 'you' : c.source }}</span>
              <span class="shrink-0 text-xs text-muted-foreground" :title="when(c.createdAt)">{{ ago(c.createdAt) }}</span>
            </div>
          </div>
          <div v-else class="max-h-[28rem] space-y-4 overflow-y-auto">
            <p v-if="!chats.length && find" class="py-6 text-center text-sm text-muted-foreground">Nothing matches “{{ find }}”.</p>
            <p v-else-if="!chats.length" class="py-6 text-center text-sm text-muted-foreground">No conversations yet. Press the robot's talk button (or touch and hold its head) and speak.</p>
            <div v-for="c in chats" :key="c.id" class="space-y-2">
              <div class="flex justify-end"><p class="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2 text-sm text-primary-foreground">{{ c.heard }}</p></div>
              <div class="flex items-end gap-2">
                <MessageCircle class="size-4 shrink-0 text-muted-foreground" />
                <p class="max-w-[80%] rounded-2xl rounded-bl-md bg-muted px-4 py-2 text-sm">{{ c.reply }}</p>
              </div>
              <p class="text-center text-[11px] text-muted-foreground">{{ when(c.createdAt) }} · answered in {{ (c.ms / 1000).toFixed(1) }} s</p>
            </div>
          </div>
        </Card>

        <!-- This robot's own settings -->
        <Card class="gap-5 px-5 sm:px-6">
          <div>
            <h2 class="text-lg font-extrabold">Just for {{ robot.name }}</h2>
            <p class="text-sm text-muted-foreground">Leave these empty to use the settings every robot shares.</p>
          </div>
          <div class="grid gap-5 sm:grid-cols-2">
            <Field label="Eye colour">
              <ColorField v-model="eyeOverride" />
              <div class="mt-2 flex gap-2">
                <Button size="sm" @click="saveOverrides({ eyeColor: eyeOverride })">Use this colour</Button>
                <Button size="sm" variant="ghost" @click="(eyeOverride = ''), saveOverrides({ eyeColor: '' })">Shared colour</Button>
              </div>
            </Field>
            <Field label="Face theme" hint="Its own theme brings that theme's colours, unless it has its own eye colour.">
              <Select :model-value="(robot.overrides.faceTheme as string) ?? ''" @update:model-value="(v) => saveOverrides({ faceTheme: v })">
                <option value="">Shared ({{ faceTheme(face?.theme).label }})</option>
                <option v-for="t in faceThemes" :key="t.key" :value="t.key">{{ t.label }}</option>
              </Select>
            </Field>
            <Field label="Resting face" hint="The clock or weather it shows while it rests (set up on the Face & chest page).">
              <Select :model-value="(robot.overrides.clockFace as string) ?? ''" @update:model-value="(v) => saveOverrides({ clockFace: v })">
                <option value="">Shared ({{ clockFace(settings?.clock.face).label }})</option>
                <optgroup label="Clocks"><option v-for="c in clockFaces.filter((c) => c.kind !== 'weather')" :key="c.key" :value="c.key">{{ c.label }}</option></optgroup>
                <optgroup label="Weather"><option v-for="c in clockFaces.filter((c) => c.kind === 'weather')" :key="c.key" :value="c.key">{{ c.label }}</option></optgroup>
              </Select>
            </Field>
            <Field label="Body colour" hint="So its picture here matches the real one.">
              <Select :model-value="(robot.overrides.shell as string) ?? ''" @update:model-value="(v) => saveOverrides({ shell: v })">
                <option value="">Shared ({{ shellColor(face?.shell).label }})</option>
                <option v-for="sh in shells" :key="sh.key" :value="sh.key">{{ sh.label }}</option>
              </Select>
            </Field>
            <Field label="Resting expression">
              <Select :model-value="(robot.overrides.idleExpression as string) ?? ''" @update:model-value="(v) => saveOverrides({ idleExpression: v })">
                <option value="">Shared ({{ face?.idleExpression }})</option>
                <option v-for="e in expressions" :key="e.key" :value="e.key">{{ e.emoji }} {{ e.label }}</option>
              </Select>
            </Field>
            <Field label="Resting chest">
              <Select :model-value="(robot.overrides.idleAnimation as string) ?? ''" @update:model-value="(v) => saveOverrides({ idleAnimation: v })">
                <option value="">Shared ({{ settings?.chest.idleAnimation }})</option>
                <option v-for="a in anims" :key="a.key" :value="a.key">{{ a.label }}</option>
              </Select>
            </Field>
            <Field label="Voice" hint="One of the voices on the server. Hear and add them on the Voice page.">
              <Select :model-value="(robot.overrides.ttsVoice as string) ?? ''" @update:model-value="(v) => saveOverrides({ ttsVoice: v })">
                <option value="">Shared ({{ settings?.voice.ttsVoice }})</option>
                <option v-if="robot.overrides.ttsVoice && !voices.some((v) => v.key === robot!.overrides.ttsVoice)" :value="robot.overrides.ttsVoice">{{ robot.overrides.ttsVoice }}</option>
                <option v-for="v in voices" :key="v.key" :value="v.key">{{ v.key }}{{ v.custom ? ' (yours)' : '' }}</option>
              </Select>
            </Field>
            <Field label="Robot voice effect" hint="Its own preset, so two robots don't sound alike.">
              <Select :model-value="(robot.overrides.voiceEffects as string) ?? ''" @update:model-value="(v) => saveOverrides({ voiceEffects: v })">
                <option value="">Shared ({{ effectPresets.find((p) => p.key === settings?.voice.effects.preset)?.label ?? 'your own mix' }})</option>
                <option v-for="p in effectPresets" :key="p.key" :value="p.key">{{ p.emoji }} {{ p.label }}</option>
              </Select>
            </Field>
            <Field label="Personality" hint="Or say “switch to Grumble” to the robot.">
              <Select :model-value="(robot.overrides.personality as string) ?? ''" @update:model-value="(v) => saveOverrides({ personality: v })">
                <option value="">Shared ({{ personalities.find((p) => p.id === settings?.ai.personality)?.name ?? settings?.ai.personality }})</option>
                <option v-for="p in personalities" :key="p.id" :value="p.id">{{ p.name }}</option>
              </Select>
            </Field>
            <Field label="Notes just for this robot" hint="Added to its personality, e.g. which room it's in." class="sm:col-span-2">
              <Textarea :model-value="(robot.overrides.persona as string) ?? ''" rows="2" placeholder="e.g. You live in the kitchen and keep an eye on the kettle." @change="(e: Event) => saveOverrides({ persona: (e.target as HTMLTextAreaElement).value })" />
            </Field>
          </div>
          <div class="flex justify-end border-t pt-4">
            <Dialog v-model:open="removeOpen">
              <DialogTrigger as-child><Button variant="ghost" class="text-destructive"><Trash2 /> Remove robot</Button></DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Remove {{ robot.name }}?</DialogTitle>
                  <DialogDescription>Its command history and conversations are deleted too. The robot will show a new pairing code the next time it starts.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button variant="outline" @click="removeOpen = false">Keep it</Button>
                  <Button variant="destructive" @click="remove">Remove</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </Card>
      </div>
    </div>
  </div>
</template>
