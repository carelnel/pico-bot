<script setup lang="ts">
import { BatteryCharging, Check, CircleAlert, CircleCheck, CircleX, EyeOff, Hand, Info, LoaderCircle, Play, Plane, Presentation, Send, Smartphone, Sparkles, Square, Sun, Trash2, Wifi, WifiOff } from '@lucide/vue'
import { clone } from '~/lib/utils'
import { ago } from '~/lib/time'
import { clockPalette } from '~~/shared/clock'
import { actMs, buildShow, demoSwitchedOn, privateGroups, showActKeys, showActs, showMs } from '~~/shared/demo'
import type { Settings } from '~~/shared/settings'
import { faceLook } from '~~/shared/settings'

interface Item { key: string; label: string; state: 'good' | 'warn' | 'bad' | 'info'; detail: string; to?: string; action?: 'try-away' | 'add-wifi' }
interface Ready {
  id: string; name: string; online: boolean; lastSeen: string | null; link: string | null; ssid: string | null; rssi: number | null; mode: string | null
  networks: string[]; canShow: boolean; parts: { chest: boolean; arms: boolean; sound: boolean; touch: boolean }
  demo: { on: boolean; why: 'switch' | 'away' | null }
  verdict: 'ready' | 'almost' | 'not'; items: Item[]; acts: { key: string; plays: boolean; note: string }[]
  leftovers: { since: string; ended: string | null; conversations: number; reminders: number } | null
}
interface DemoInfo { on: boolean; until: string; robots: Ready[]; server: Item[] }

const { settings, save, load: loadSettings } = useSettings()
type Edits = Omit<Settings['demo'], 'on' | 'until'>
const edits = ref<Edits | null>(null)
const saved = computed<Edits | null>(() => {
  if (!settings.value) return null
  const { on: _on, until: _until, ...rest } = settings.value.demo
  return rest
})
watch(saved, (s) => s && !edits.value && (edits.value = clone(s)), { immediate: true })
const changed = computed(() => Boolean(saved.value && edits.value && JSON.stringify(saved.value) !== JSON.stringify(edits.value)))
async function saveAll() {
  if (!edits.value) return false
  const s = await save('demo', edits.value)
  if (s) edits.value = clone(saved.value!)
  return Boolean(s)
}

const info = ref<DemoInfo | null>(null)
async function refresh() {
  info.value = (await $fetch<DemoInfo>('/api/demo').catch(() => null)) ?? info.value
}
usePoll(refresh, 3000)

// --- the switch ---
const on = computed(() => (settings.value ? demoSwitchedOn(settings.value.demo) : false))
const hours = ref(0)
const lengths = [{ value: 0, label: 'Until I switch it off' }, { value: 1, label: '1 hour' }, { value: 2, label: '2 hours' }, { value: 4, label: '4 hours' }]
const switching = ref(false)
async function flip(to: boolean) {
  switching.value = true
  const s = await api('/api/demo/switch', { method: 'POST', body: { on: to, ...(to && hours.value ? { hours: hours.value } : {}) } })
  switching.value = false
  if (!s) return
  await loadSettings()
  await refresh()
  useToast().good(to ? 'Demo mode is on. Robots pick it up within a few seconds.' : 'Demo mode is off. Each robot tells you what it held back once it is home.')
}
const untilWords = computed(() => {
  const u = settings.value?.demo.until
  return u ? `until ${new Date(u).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'until you switch it off'
})
const awayNow = computed(() => info.value?.robots.filter((r) => r.demo.on && r.demo.why === 'away') ?? [])

// --- the robot this page plays on ---
// (The one picked in the menu, if it can go to a demo.)
const { robotId: current, pick } = useCurrentRobot()
const robotId = computed(() => (info.value?.robots.find((r) => r.id === current.value) ?? info.value?.robots.find((r) => r.online) ?? info.value?.robots[0])?.id ?? null)
const its = computed(() => settingsOf(robotId.value))
const robot = computed(() => info.value?.robots.find((r) => r.id === robotId.value) ?? null)
const seconds = ref(0)
usePoll(() => (seconds.value = robot.value?.lastSeen ? Math.max(0, Math.round((Date.now() - Date.parse(robot.value.lastSeen)) / 1000)) : 0), 1000)
// How the connection is doing, in a word: a robot checks in every two seconds.
const reach = computed(() => {
  const r = robot.value
  if (!r) return null
  if (!r.online) return { text: r.lastSeen ? `Out of reach. Last heard from ${ago(r.lastSeen)}.` : 'Never heard from.', tone: 'bad' as const, icon: WifiOff }
  if (seconds.value > 7) return { text: `Slow connection: last check-in ${seconds.value} s ago`, tone: 'warn' as const, icon: Wifi }
  return { text: r.link === 'away' ? `Away from home, on "${r.ssid ?? 'a hotspot'}"` : `At home${r.ssid ? `, on "${r.ssid}"` : ''}`, tone: 'good' as const, icon: r.link === 'away' ? Plane : Wifi }
})
const tones = { good: 'bg-good/15 text-good', warn: 'bg-warn/20 text-warn-text', bad: 'bg-destructive/15 text-destructive' }
const verdicts = {
  ready: { text: 'Ready to demo', icon: CircleCheck, tone: 'bg-good/15 text-good' },
  almost: { text: 'Nearly ready', icon: CircleAlert, tone: 'bg-warn/20 text-warn-text' },
  not: { text: 'Not ready yet', icon: CircleX, tone: 'bg-destructive/15 text-destructive' },
}
const marks = {
  good: { icon: CircleCheck, tone: 'text-good' },
  warn: { icon: CircleAlert, tone: 'text-warn-text' },
  bad: { icon: CircleX, tone: 'text-destructive' },
  info: { icon: Info, tone: 'text-muted-foreground' },
}

// --- things the check can fix on the spot ---
const trying = ref(false)
async function tryAway(id: string) {
  trying.value = true
  if (await api('/api/away/try', { method: 'POST', body: { robotId: id, to: 'away' } })) useToast().good('Asked. It goes out through the internet and back in for five minutes: watch this page say "Away from home" within about ten seconds.')
  setTimeout(() => (trying.value = false), 5000)
}
const wifiFor = ref('')
const net = reactive({ ssid: '', password: '' })
async function addWifi(id: string) {
  if (!net.ssid.trim()) return
  if (await api(`/api/robots/${id}/commands`, { method: 'POST', body: { type: 'wifi', ssid: net.ssid.trim(), password: net.password } })) {
    useToast().good(`Sent. It remembers "${net.ssid.trim()}" for the next place it is switched on.`)
    Object.assign(net, { ssid: '', password: '' })
    wifiFor.value = ''
  }
}

// --- the show ---
const face = computed(() => its.value?.face)
const score = computed(() => buildShow({ acts: edits.value?.acts, greeting: edits.value?.greeting, message: edits.value?.message, farewell: edits.value?.farewell, picture: edits.value?.picture, clockFace: its.value?.clock.face }))
const total = computed(() => Math.round(showMs(score.value) / 1000))
const lengthOf = (key: string) => Math.round(actMs(buildShow({ acts: [key], greeting: edits.value?.greeting, message: edits.value?.message, farewell: edits.value?.farewell, picture: edits.value?.picture })[0]!) / 1000)
const actOn = (key: string) => !edits.value?.acts.length || edits.value.acts.includes(key)
function toggleAct(key: string, value: boolean) {
  if (!edits.value) return
  const now = new Set(edits.value.acts.length ? edits.value.acts : showActKeys)
  if (value) now.add(key)
  else now.delete(key)
  // All of them is saved as "all" (an empty list), so an act added in a later version joins in by itself.
  edits.value.acts = now.size === showActKeys.length ? [] : showActKeys.filter((k) => now.has(k))
  if (!now.size) edits.value.acts = [key]
}
const player = useShowPlayer()
const { live: weather } = useWeather()
const clockPreview = computed(() => {
  const c = its.value?.clock
  if (player.look.clock === null || !c) return null
  const key = player.look.clock || c.face
  return { face: key, colors: clockPalette(key, c.matchFace, faceLook(face.value), c.own), options: c, timeZone: c.timeZone, weather: weather.value }
})
// The little tunes, quietly, in the browser.
let audio: AudioContext | undefined
player.onTune.value = (notes) => {
  try {
    audio ??= new AudioContext()
    let at = audio.currentTime
    for (let i = 0; i + 1 < notes.length; i += 2) {
      const osc = audio.createOscillator()
      const gain = audio.createGain()
      osc.frequency.value = notes[i]!
      gain.gain.value = 0.04
      osc.connect(gain).connect(audio.destination)
      osc.start(at)
      at += notes[i + 1]! / 1000
      osc.stop(at)
    }
  } catch {
    // No sound in this browser: the preview is the same without it.
  }
}
onBeforeUnmount(() => audio?.close().catch(() => null))
const preview = (key?: string) => player.play(key ? buildShow({ acts: [key], greeting: edits.value?.greeting, message: edits.value?.message, farewell: edits.value?.farewell, picture: edits.value?.picture, clockFace: its.value?.clock.face }) : score.value)
const actLabel = computed(() => showActs.find((a) => a.key === player.act.value)?.label ?? '')

const sending = ref('')
async function playOn(key?: string) {
  if (!robot.value) return
  if (changed.value && !(await saveAll())) return
  sending.value = key ?? 'all'
  const ok = await api('/api/demo/show', { method: 'POST', body: { robotId: robot.value.id, ...(key ? { act: key } : {}) } })
  sending.value = ''
  if (ok) {
    useToast().good(key ? `${robot.value.name} is playing "${showActs.find((a) => a.key === key)?.label}".` : `Showtime! ${robot.value.name} plays the whole show by itself from here.`)
    preview(key)
  }
}
async function stopOn() {
  player.stop()
  if (robot.value?.online) await api('/api/demo/show', { method: 'POST', body: { robotId: robot.value.id, stop: true } })
}

// --- afterwards ---
const leftovers = computed(() => (info.value?.robots ?? []).filter((r) => r.leftovers && !r.demo.on && r.leftovers.conversations + r.leftovers.reminders > 0))
async function tidy(r: Ready) {
  if (!(await confirmIt({ title: `Forget the demo on ${r.name}?`, text: 'What the room said to it is removed from its history, and the reminders and timers set during the demo are cancelled. Your own things are not touched.', yes: 'Forget it', danger: true }))) return
  const done = await api<{ conversations: number; reminders: number }>('/api/demo/tidy', { method: 'POST', body: { robotId: r.id } })
  if (done) useToast().good(`Gone: ${done.conversations} conversation${done.conversations === 1 ? '' : 's'}, ${done.reminders} reminder${done.reminders === 1 ? '' : 's'} or timer${done.reminders === 1 ? '' : 's'}.`)
  await refresh()
}
const span = (l: NonNullable<Ready['leftovers']>) => {
  const t = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })
  return l.ended ? `${t(l.since)} to ${new Date(l.ended).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : `since ${t(l.since)}`
}
</script>

<template>
  <div v-if="edits && settings">
    <PageHeader title="Demo mode" subtitle="For showing your robot to other people: at the office, at a friend's, on a stage. It has a show it plays by itself, keeps your private things to itself, and stays charming when the Wi-Fi doesn't.">
      <SaveBar :changed="changed" :save="saveAll" :undo="() => saved && (edits = clone(saved))" />
    </PageHeader>

    <!-- The switch -->
    <Card class="mb-6 gap-4 px-6" :class="on && 'border-primary/50 bg-primary/5'">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <span class="flex size-11 items-center justify-center rounded-2xl" :class="on ? 'bg-primary text-primary-foreground' : 'bg-primary/15 text-primary'"><Presentation class="size-5" /></span>
          <div>
            <h2 id="start-a-demo" class="text-lg font-extrabold">{{ on ? 'A demo is on' : 'Start a demo' }}</h2>
            <p class="text-sm text-muted-foreground">
              <template v-if="on">On {{ untilWords }}. Your private things are tucked away on every robot.</template>
              <template v-else-if="awayNow.length">{{ awayNow.map((r) => r.name).join(' and ') }} {{ awayNow.length > 1 ? 'are' : 'is' }} away from home, so {{ awayNow.length > 1 ? 'they are' : 'it is' }} in demo mode already.</template>
              <template v-else>Switch it on when people are about to meet your robot.</template>
            </p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Segmented v-if="!on" v-model="hours" :options="lengths" size="sm" aria-label="How long the demo lasts" />
          <Button v-if="!on" :disabled="switching" @click="flip(true)"><LoaderCircle v-if="switching" class="animate-spin" /><Play v-else /> Start the demo</Button>
          <Button v-else variant="secondary" :disabled="switching" @click="flip(false)"><Square /> End the demo</Button>
        </div>
      </div>
      <Field inline label="Switch on by itself when a robot is away from home" hint="A robot that checks in through the away address is somewhere else, among other people. It goes into demo mode there without you remembering to, and out of it when it is back on your own Wi-Fi.">
        <Switch v-model="edits.whenAway" />
      </Field>
    </Card>

    <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_25rem]">
      <div class="min-w-0 space-y-6">
        <!-- Ready? -->
        <Card class="gap-5 px-6">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="text-lg font-extrabold">Ready to demo?</h2>
              <p class="text-sm text-muted-foreground">Look at this at home, the evening before. Everything it finds can be fixed from here.</p>
            </div>
            <Select v-if="info && info.robots.length > 1" :model-value="robotId" aria-label="Which robot" class="w-44" @update:model-value="pick(String($event))">
              <option v-for="r in info.robots" :key="r.id" :value="r.id">{{ r.name }}</option>
            </Select>
          </div>
          <PageLoading v-if="!info" />
          <EmptyState v-else-if="!robot" title="No robots yet" text="Pair a robot first. Then come back here before you take it anywhere." />
          <template v-else>
            <div class="flex flex-wrap items-center gap-2">
              <span class="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-extrabold" :class="verdicts[robot.verdict].tone"><component :is="verdicts[robot.verdict].icon" class="size-4" /> {{ robot.name }}: {{ verdicts[robot.verdict].text.toLowerCase() }}</span>
              <span v-if="reach" class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" :class="tones[reach.tone]"><component :is="reach.icon" class="size-3.5" /> {{ reach.text }}</span>
              <span v-if="robot.demo.on" class="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-bold text-primary"><EyeOff class="size-3.5" /> Keeping things private</span>
            </div>
            <ul class="space-y-3.5">
              <li v-for="i in robot.items" :key="i.key" class="flex gap-3 text-sm">
                <component :is="marks[i.state].icon" class="mt-0.5 size-5 shrink-0" :class="marks[i.state].tone" />
                <div class="min-w-0 flex-1 space-y-1.5">
                  <p><span class="font-bold">{{ i.label }}.</span> <span class="text-pretty text-muted-foreground">{{ i.detail }}</span></p>
                  <div v-if="(i.action && robot.online) || i.to" class="flex flex-wrap items-center gap-2">
                    <Button v-if="i.action === 'try-away' && robot.online && robot.link !== 'away'" size="sm" variant="secondary" :disabled="trying" @click="tryAway(robot.id)"><Plane /> Try the away address now</Button>
                    <Button v-if="i.action === 'add-wifi' && robot.online && wifiFor !== robot.id" size="sm" variant="secondary" @click="wifiFor = robot.id"><Smartphone /> Add {{ i.state === 'good' ? 'another network' : 'your phone\'s hotspot' }}</Button>
                    <NuxtLink v-if="i.to && i.state !== 'good'" :to="i.to" class="text-xs font-bold text-primary hover:underline">Fix it there →</NuxtLink>
                  </div>
                  <form v-if="i.action === 'add-wifi' && wifiFor === robot.id" class="space-y-3 rounded-2xl border p-4" @submit.prevent="addWifi(robot.id)">
                    <div class="grid gap-3 sm:grid-cols-2">
                      <Field label="Hotspot name" hint="Exactly as your phone shows it. An apostrophe typed plainly is fine.">
                        <Input v-model="net.ssid" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Sam's iPhone" />
                      </Field>
                      <Field label="Password">
                        <SecretInput v-model="net.password" autocomplete="off" />
                      </Field>
                    </div>
                    <p class="text-xs text-pretty text-muted-foreground">The robot only sees 2.4 GHz. iPhone: Settings, Personal Hotspot, "Maximise Compatibility" on, and keep that screen open while the robot joins. Android: set the hotspot's band to 2.4 GHz.</p>
                    <div class="flex gap-2">
                      <Button type="submit" size="sm" :disabled="!net.ssid.trim()"><Send /> Teach it</Button>
                      <Button type="button" size="sm" variant="ghost" @click="wifiFor = ''">Cancel</Button>
                    </div>
                  </form>
                </div>
              </li>
            </ul>
            <div class="border-t pt-4">
              <p class="mb-3 text-xs font-bold tracking-widest text-muted-foreground uppercase">Your server</p>
              <ul class="space-y-3.5">
                <li v-for="i in info!.server" :key="i.key" class="flex gap-3 text-sm">
                  <component :is="marks[i.state].icon" class="mt-0.5 size-5 shrink-0" :class="marks[i.state].tone" />
                  <p class="min-w-0 flex-1"><span class="font-bold">{{ i.label }}.</span> <span class="text-pretty text-muted-foreground">{{ i.detail }}</span> <NuxtLink v-if="i.to && i.state !== 'good'" :to="i.to" class="text-xs font-bold whitespace-nowrap text-primary hover:underline">Open →</NuxtLink></p>
                </li>
              </ul>
            </div>
          </template>
        </Card>

        <!-- The show -->
        <Card class="gap-5 px-6">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Sparkles class="size-5" /></span>
              <div>
                <h2 class="text-lg font-extrabold">The show</h2>
                <p class="text-sm text-muted-foreground">About {{ total }} seconds. The robot plays it by itself, so it works with no connection at all.</p>
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              <Button :disabled="!robot?.online || !robot.canShow || Boolean(sending)" :title="!robot ? '' : !robot.online ? `${robot.name} is out of reach: start it from the robot itself` : !robot.canShow ? 'Update its firmware first' : ''" @click="playOn()"><LoaderCircle v-if="sending === 'all'" class="animate-spin" /><Play v-else /> Play on {{ robot?.name ?? 'the robot' }}</Button>
              <Button variant="secondary" :disabled="!robot?.online && !player.playing.value" @click="stopOn"><Square /> Stop</Button>
            </div>
          </div>

          <div class="grid gap-6 2xl:grid-cols-[15rem_minmax(0,1fr)]">
            <div class="flex flex-col items-center gap-3">
              <div class="rounded-3xl bg-muted/50 p-4">
                <RobotPreview
                  :size="200"
                  :expression="player.look.expression"
                  :chest="player.look.chest"
                  :chest-custom="player.look.custom.length ? [...settings.chest.custom, ...player.look.custom] : null"
                  :thinking="player.look.thinking"
                  :text="player.look.text"
                  :gesture="player.gesture.value"
                  :clock="clockPreview"
                  :picture="player.look.picture || null"
                  :look="faceLook(face)"
                  :shell="face?.shell"
                  :mono="settings.chest.driver === 'max7219'"
                />
              </div>
              <div class="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="How far the preview is" :aria-valuenow="Math.round(player.progress.value * 100)" aria-valuemin="0" aria-valuemax="100">
                <div class="h-full rounded-full bg-primary transition-[width] duration-300" :style="{ width: `${player.progress.value * 100}%` }" />
              </div>
              <p class="h-5 text-xs font-semibold text-muted-foreground">{{ player.playing.value ? actLabel : 'A preview, here in the browser' }}</p>
              <Button size="sm" variant="secondary" @click="player.playing.value ? player.stop() : preview()"><component :is="player.playing.value ? Square : Play" /> {{ player.playing.value ? 'Stop the preview' : 'Preview the show' }}</Button>
            </div>

            <ul class="divide-y">
              <li v-for="a in showActs" :key="a.key" class="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <Switch :model-value="actOn(a.key)" :aria-label="`Play the act: ${a.label}`" @update:model-value="toggleAct(a.key, $event)" />
                <div class="min-w-0 flex-1" :class="!actOn(a.key) && 'opacity-50'">
                  <p class="text-sm font-bold">{{ a.label }} <span class="font-normal text-muted-foreground">· {{ lengthOf(a.key) }} s</span></p>
                  <p class="text-xs text-pretty text-muted-foreground">{{ a.blurb }}<template v-if="robot?.acts.find((x) => x.key === a.key)?.note"> On {{ robot.name }}: {{ robot.acts.find((x) => x.key === a.key)?.note }}.</template></p>
                </div>
                <button type="button" class="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground" :aria-label="`Preview the act: ${a.label}`" title="Preview here" @click="preview(a.key)"><Play class="size-4" /></button>
                <button type="button" class="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40" :disabled="!robot?.online || !robot.canShow || Boolean(sending)" :aria-label="`Play the act on the robot: ${a.label}`" title="Play this act on the robot" @click="playOn(a.key)"><LoaderCircle v-if="sending === a.key" class="size-4 animate-spin" /><Send v-else class="size-4" /></button>
              </li>
            </ul>
          </div>

          <div class="grid gap-4 border-t pt-5 sm:grid-cols-3">
            <Field label="Hello, on its face" hint="A word or two when it wakes up.">
              <Input v-model="edits.greeting" maxlength="24" placeholder="HI!" />
            </Field>
            <Field label="Across its chest" hint="Scrolls by in the light show.">
              <Input v-model="edits.message" maxlength="28" placeholder="HELLO!" />
            </Field>
            <Field label="Goodbye, on its face" hint="The last thing it shows.">
              <Input v-model="edits.farewell" maxlength="24" placeholder="BYE!" />
            </Field>
          </div>
          <div class="space-y-2">
            <p id="show-picture" class="text-sm font-semibold">Your logo in the show</p>
            <p class="text-xs text-muted-foreground">It comes up right after hello, and again at the end.</p>
            <PicturePicker v-model="edits.picture" labelled-by="show-picture" />
          </div>
          <p class="text-sm text-pretty text-muted-foreground"><span class="font-semibold text-foreground">Three ways to start it.</span> The button here. Saying "do your show". Or, during a demo, on the robot itself: <template v-if="robot?.parts.sound">when it can't reach your server, </template>press its talk button{{ robot?.parts.touch ? ' or hold its head' : '' }}. The same button{{ robot?.parts.touch ? ', or a tap on its head,' : '' }} stops it.</p>
        </Card>

        <!-- Private -->
        <Card class="gap-5 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><EyeOff class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">What stays private</h2>
              <p class="text-sm text-muted-foreground">In a demo anyone can talk to it. These it keeps to itself, with a wink.</p>
            </div>
          </div>
          <div class="space-y-4">
            <Field v-for="g in privateGroups" :key="g.key" inline :label="g.label" :hint="g.blurb">
              <Switch v-model="edits.hide[g.key]" />
            </Field>
          </div>
          <div class="space-y-2 rounded-2xl border p-4 text-sm text-pretty text-muted-foreground">
            <p><span class="font-semibold text-foreground">What still works for the room.</span> Timers, and reminders up to an hour away ("remind me in a minute to clap"). The time, the weather, jokes, games, its faces and chest drawings, and proper conversation if it has an AI.</p>
            <p><span class="font-semibold text-foreground">Nothing is lost.</span> A reminder or a meeting that comes up during the demo is held, and the robot tells you once the demo is over and it is back home. It learns nothing about the people it meets, and their words stay out of its diary.</p>
            <p><span class="font-semibold text-foreground">On this screen too.</span> While a demo is on, the Today and Memory pages and the home page hide your things until you ask for them.</p>
          </div>
        </Card>

        <!-- Looking its best -->
        <Card class="gap-5 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Sun class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">Looking its best</h2>
              <p class="text-sm text-muted-foreground">How it carries itself while people are watching.</p>
            </div>
          </div>
          <Field inline label="Stay awake" hint="No dozing off and no clock face in the middle of a demo, however long nobody touches it.">
            <Switch v-model="edits.keepAwake" />
          </Field>
          <Field inline label="Full brightness" hint="Screen and chest turned up for a bright office, whatever they are set to at home. Night mode's dimming waits.">
            <Switch v-model="edits.bright" />
          </Field>
        </Card>

        <!-- Afterwards -->
        <Card v-if="leftovers.length" class="gap-4 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Trash2 class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">After the demo</h2>
              <p class="text-sm text-muted-foreground">What the room said and set is still in the robot's history. One press forgets it.</p>
            </div>
          </div>
          <ul class="divide-y">
            <li v-for="r in leftovers" :key="r.id" class="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
              <div class="min-w-0 flex-1 text-sm">
                <p class="font-bold">{{ r.name }} <span class="font-normal text-muted-foreground">· {{ span(r.leftovers!) }}</span></p>
                <p class="text-muted-foreground">{{ r.leftovers!.conversations }} conversation{{ r.leftovers!.conversations === 1 ? '' : 's' }}, {{ r.leftovers!.reminders }} reminder{{ r.leftovers!.reminders === 1 ? '' : 's' }} or timer{{ r.leftovers!.reminders === 1 ? '' : 's' }} still set</p>
              </div>
              <Button size="sm" variant="secondary" @click="tidy(r)"><Trash2 /> Forget the demo</Button>
            </li>
          </ul>
        </Card>
      </div>

      <!-- The guide -->
      <div class="space-y-6">
        <Card class="h-fit gap-4 px-6">
          <h2 class="text-lg font-extrabold">If the connection lets you down</h2>
          <p class="text-sm text-pretty text-muted-foreground">A phone hotspot in a meeting room is the weakest part of any demo. In demo mode the robot is built to shrug it off.</p>
          <ul class="space-y-3 text-sm">
            <li class="flex gap-3"><Check class="mt-0.5 size-4 shrink-0 text-good" /><p><span class="font-semibold">No error faces.</span> <span class="text-muted-foreground">No Wi-Fi symbol on its chest, no "WI-FI ?" and no setup code on its face. It looks for the hotspot quietly and carries on.</span></p></li>
            <li class="flex gap-3"><Check class="mt-0.5 size-4 shrink-0 text-good" /><p><span class="font-semibold">It keeps itself busy.</span> <span class="text-muted-foreground">Cut off from your server it still blinks, looks around and does a little something every twenty seconds or so.</span></p></li>
            <li class="flex gap-3"><Hand class="mt-0.5 size-4 shrink-0 text-primary" /><p><span class="font-semibold">The show is in its pocket.</span> <span class="text-muted-foreground">Press its talk button{{ robot?.parts.touch ? ' or hold its head' : '' }} and it plays the whole show with nobody to ask. That is your plan B, and nobody will know.</span></p></li>
            <li class="flex gap-3"><Check class="mt-0.5 size-4 shrink-0 text-good" /><p><span class="font-semibold">Switched on too early?</span> <span class="text-muted-foreground">If it starts before the hotspot is up it starts anyway, and joins when the hotspot appears.</span></p></li>
            <li class="flex gap-3"><Check class="mt-0.5 size-4 shrink-0 text-good" /><p><span class="font-semibold">No stale surprises.</span> <span class="text-muted-foreground">A button you pressed here while it was out of reach is dropped after half a minute, instead of going off later out of the blue.</span></p></li>
            <li class="flex gap-3"><Check class="mt-0.5 size-4 shrink-0 text-good" /><p><span class="font-semibold">A question that gets no answer</span> <span class="text-muted-foreground">ends in a puzzled look after forty seconds at most, not in a warning sign.</span></p></li>
          </ul>
        </Card>

        <Card class="h-fit gap-4 px-6">
          <h2 class="text-lg font-extrabold">On the day</h2>
          <ol class="space-y-4 text-sm">
            <li
v-for="(s, n) in [
              ['The evening before', 'Everything above green. Press Preview, then Play on the robot, so you have seen the show once. Pack the power supply and cable it runs on at home.'],
              ['Hotspot first', 'At the office, switch your phone\'s hotspot on (2.4 GHz; on an iPhone keep the Personal Hotspot screen open), then power the robot.'],
              ['Give it half a minute', 'It needs about fifteen seconds longer than at home to find its way back to your server. Its eyes are open and it reacts to you from the start.'],
              ['This page on your phone', 'With Tailscale or Twingate on, open the portal and come here. The Remote page has the big buttons for faces, words and arms.'],
              ['Showtime', 'Start with the show. Then let people talk to it, set a timer, ask for a joke. If the room\'s Wi-Fi is fighting you, the button on the robot is all you need.'],
            ]" :key="n" class="flex gap-3">
              <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-extrabold text-primary">{{ n + 1 }}</span>
              <div class="min-w-0"><p class="font-semibold">{{ s[0] }}</p><p class="text-pretty text-muted-foreground">{{ s[1] }}</p></div>
            </li>
          </ol>
          <p class="flex items-start gap-2 rounded-2xl border p-3 text-xs text-pretty text-muted-foreground"><BatteryCharging class="mt-0.5 size-4 shrink-0" /> A power bank works if it does not switch itself off at low current: many do after half a minute. Try yours at home for ten minutes first.</p>
        </Card>
      </div>
    </div>
  </div>
  <PageLoading v-else />
</template>
