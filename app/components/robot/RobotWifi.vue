<script setup lang="ts">
import { CircleAlert, CircleCheck, LoaderCircle, Lock, Pin, Plus, Radar, Trash2, Wifi, WifiHigh, WifiLow, WifiZero } from '@lucide/vue'
import type { Command, CommandRecord, NearbyNetwork, RobotSummary } from '~~/shared/protocol'
import { signalWords } from '~~/shared/signal'

// A robot's Wi-Fi: the network it is on, the ones it knows, the ones it hears around it with their
// strength, and changing to another one now.
const props = defineProps<{ robot: RobotSummary; canManage: boolean }>()

const canPick = computed(() => {
  const [major = 0, minor = 0] = (props.robot.firmware ?? '0').split('.').map(Number)
  return props.robot.firmware === 'sim' || major > 0 || minor >= 17
})
const ready = computed(() => canPick.value && props.robot.online && props.robot.state.mode !== 'rescue')

const list = ref<{ at: string; nets: NearbyNetwork[] } | null>(null)
const join = ref<CommandRecord | null>(null)
const now = ref(Date.now())
const url = computed(() => `/api/robots/${props.robot.id}`)
async function load() {
  now.value = Date.now()
  const r = await $fetch<{ list: typeof list.value; join: CommandRecord | null }>(`${url.value}/networks`).catch(() => null)
  if (r) ({ list: list.value, join: join.value } = r)
}
usePoll(load, 2000)

const send = (command: Command) => api<CommandRecord>(`${url.value}/commands`, { method: 'POST', body: command })

// --- looking around ---
const LOOK_S = 60
const lookingUntil = ref(0)
const lookedSince = ref(0)
const looking = computed(() => now.value < lookingUntil.value)
async function look() {
  if (!(await send({ type: 'wifi_scan', seconds: LOOK_S }))) return
  now.value = lookedSince.value = Date.now()
  lookingUntil.value = now.value + LOOK_S * 1000
}
// What it heard ten minutes ago says little about now.
const heard = computed(() => (list.value && now.value - Date.parse(list.value.at) < 10 * 60_000 ? list.value : null))
const waiting = computed(() => looking.value && (!heard.value || Date.parse(heard.value.at) < lookedSince.value))
const heardAgo = computed(() => {
  const s = heard.value ? Math.max(0, Math.round((now.value - Date.parse(heard.value.at)) / 1000)) : 0
  return s < 3 ? 'just now' : s < 90 ? `${s} s ago` : `${Math.round(s / 60)} min ago`
})

// --- the networks ---
// Phones name their hotspot with a curly apostrophe, which nobody types.
const plain = (s: string) => s.replace(/[\u2019\u2018\u02BC`]/g, '\'').trim()
const same = (a?: string | null, b?: string | null) => Boolean(a && b && plain(a) === plain(b))
interface Row { ssid: string; rssi: number | null; best: number | null; locked: boolean; points: number; on: boolean; picked: boolean }
const saved = computed<Row[]>(() => {
  const s = props.robot.state
  const names = [...(s.networks ?? [])]
  if (s.ssid && !names.some((n) => same(n, s.ssid))) names.unshift(s.ssid)
  return names
    .map((ssid) => {
      const near = heard.value?.nets.find((n) => same(n.ssid, ssid))
      const on = same(ssid, s.ssid)
      return { ssid, rssi: on ? (s.rssi ?? null) : (near?.rssi ?? null), best: near?.rssi ?? null, locked: near?.locked ?? true, points: near?.points ?? 0, on, picked: same(ssid, s.pick) }
    })
    .sort((a, b) => Number(b.on) - Number(a.on) || (b.rssi ?? -999) - (a.rssi ?? -999))
})
const all = ref(false)
const around = computed(() => (heard.value?.nets ?? []).filter((n) => !saved.value.some((r) => same(r.ssid, n.ssid))))
const others = computed(() => (all.value ? around.value : around.value.slice(0, 6)))
const bars = (rssi: number | null) => (rssi === null ? WifiZero : rssi >= -60 ? Wifi : rssi >= -72 ? WifiHigh : rssi >= -82 ? WifiLow : WifiZero)
const tones = { good: 'text-good', warn: 'text-warn-text', bad: 'text-destructive' }
/** It hangs on to a far access point while a nearer one with the same name is in range. */
const nearer = (r: Row) => r.on && r.points > 1 && r.best !== null && r.rssi !== null && r.best - r.rssi >= 8

// --- changing ---
const asking = ref<string | null>(null)
const password = ref('')
const starting = ref(false)
const moving = computed(() => (join.value && ['queued', 'sent'].includes(join.value.status) ? join.value : null))
const wanted = computed(() => (join.value?.payload as { ssid?: string } | undefined)?.ssid ?? '')
const ended = computed(() => (join.value?.doneAt && now.value - Date.parse(join.value.doneAt) < 3 * 60_000 ? join.value : null))
async function change(ssid: string, typed?: string) {
  starting.value = true
  const r = await send({ type: 'wifi_join', ssid, ...(typed === undefined ? {} : { password: typed }) })
  starting.value = false
  if (!r) return false
  join.value = r
  asking.value = null
  password.value = ''
  return true
}
function pickOther(n: NearbyNetwork) {
  if (!n.locked) return void change(n.ssid, '')
  password.value = ''
  asking.value = asking.value === n.ssid ? null : n.ssid
}
async function forget(ssid: string) {
  if (await send({ type: 'wifi', forget: ssid })) useToast().good(`It will forget “${ssid}” in a moment.`)
}
async function automatic() {
  if (await send({ type: 'wifi_auto' })) useToast().good('From now on it joins the strongest network it knows.')
}
const typed = reactive({ ssid: '', password: '' })
const { robots } = useRobots()
const several = computed(() => (robots.value ?? []).filter((r) => !r.virtual).length > 1)
const forAll = ref(false)
/** The network goes to every robot that is on; the ones that miss out are named. */
async function addToAll(ssid: string, password: string) {
  const r = await api<{ sent: string[]; missed: { name: string; why: 'off' | 'old' }[] }>('/api/robots/wifi', { method: 'POST', body: { ssid, password } })
  if (!r) return false
  const off = r.missed.filter((m) => m.why === 'off').map((m) => m.name)
  const old = r.missed.filter((m) => m.why === 'old').map((m) => m.name)
  const missed = [off.length ? `Not sent to ${off.join(' and ')}, which ${off.length > 1 ? 'are' : 'is'} off: do this again when ${off.length > 1 ? 'they are' : 'it is'} on.` : '', old.length ? `${old.join(' and ')} need${old.length > 1 ? '' : 's'} an update first.` : ''].filter(Boolean).join(' ')
  const done = r.sent.length ? `Sent to ${r.sent.join(', ')}.` : ''
  if (missed) useToast().show(`${done} ${missed}`.trim())
  else useToast().good(`${done} They will remember “${ssid}”.`)
  return r.sent.length > 0
}
async function add(joinNow: boolean) {
  const ssid = typed.ssid.trim()
  if (!ssid) return
  if (!joinNow && several.value && forAll.value) {
    if (await addToAll(ssid, typed.password)) Object.assign(typed, { ssid: '', password: '' })
    return
  }
  const ok = joinNow ? await change(ssid, typed.password) : await send({ type: 'wifi', ssid, password: typed.password })
  if (!ok) return
  if (!joinNow) useToast().good(`Sent. It will remember “${ssid}” for the next place you plug it in.`)
  Object.assign(typed, { ssid: '', password: '' })
}
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm font-bold"><Wifi class="mr-1 inline size-4 text-primary" />Wi-Fi networks</p>
      <Button v-if="canPick" variant="secondary" size="sm" :disabled="!ready || looking || Boolean(moving)" @click="look"><LoaderCircle v-if="looking" class="animate-spin" /><Radar v-else /> {{ looking ? 'Looking…' : 'Look for networks' }}</Button>
    </div>
    <p class="mt-1 text-xs text-muted-foreground">
      <template v-if="robot.state.pick">It tries <strong class="text-foreground">{{ robot.state.pick }}</strong> first, because you picked it, then the strongest of the others. <button type="button" class="font-semibold text-primary hover:underline disabled:opacity-50" :disabled="!ready" @click="automatic">Let it choose the strongest</button></template>
      <template v-else-if="canPick">When it starts, it joins the strongest network it knows. Join one here and it tries that one first from then on.</template>
      <template v-else>On now: <strong class="text-foreground">{{ robot.state.ssid ?? 'not known' }}</strong>. After its update to 0.17 you can see the networks around it here, and change to another one.</template>
    </p>

    <div v-if="moving" class="mt-3 flex items-start gap-2 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2.5 text-sm" role="status">
      <LoaderCircle class="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
      <span><b>Changing to {{ wanted }}.</b> It is out of touch for up to a minute. If it can't join, or can't reach this server from there, it goes back by itself.</span>
    </div>
    <div v-else-if="ended?.status === 'done'" class="mt-3 flex items-start gap-2 rounded-xl border border-good/40 bg-good/10 px-3 py-2.5 text-sm" role="status">
      <CircleCheck class="mt-0.5 size-4 shrink-0 text-good" /><span><b>It is on {{ wanted }} now.</b> It tries this one first from now on.</span>
    </div>
    <div v-else-if="ended?.status === 'failed'" class="mt-3 flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm" role="status">
      <CircleAlert class="mt-0.5 size-4 shrink-0 text-destructive" /><span><b>It didn't change to {{ wanted }}.</b> {{ ended.error }}<template v-if="robot.state.ssid"> It is on {{ robot.state.ssid }}.</template></span>
    </div>

    <ul v-if="saved.length" class="mt-3 space-y-1.5" aria-label="Networks it knows">
      <li v-for="n in saved" :key="n.ssid" class="rounded-xl border bg-background/40 px-3 py-2 text-sm">
        <div class="flex items-center gap-2">
          <span class="relative size-5 shrink-0" aria-hidden="true"><Wifi class="absolute inset-0 size-5 opacity-20" /><component :is="bars(n.rssi)" class="absolute inset-0 size-5" :class="n.rssi === null ? 'text-muted-foreground' : tones[signalWords(n.rssi).state]" /></span>
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-x-1.5"><span class="truncate font-semibold">{{ n.ssid }}</span> <Badge v-if="n.on" tone="good" class="text-[10px]">on now</Badge> <Badge v-if="n.picked" tone="brand" class="text-[10px]"><Pin class="size-2.5" /> your pick</Badge></p>
            <p v-if="n.rssi !== null" class="text-xs text-muted-foreground">{{ n.rssi }} dBm, {{ signalWords(n.rssi).label }}<template v-if="n.points > 1">, {{ n.points }} access points</template></p>
            <p v-else-if="heard" class="text-xs text-muted-foreground">not in range</p>
          </div>
          <template v-if="!n.on">
            <Button v-if="canPick" variant="secondary" size="sm" :disabled="!ready || starting || Boolean(moving)" :aria-label="`Join ${n.ssid}`" @click="change(n.ssid)">Join</Button>
            <Button variant="ghost" size="sm" :disabled="!canManage" :aria-label="`Forget ${n.ssid}`" @click="forget(n.ssid)"><Trash2 /> <span class="max-sm:sr-only">Forget</span></Button>
          </template>
        </div>
        <div v-if="canPick && nearer(n)" class="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 px-2.5 py-2 text-xs">
          <span class="min-w-[12rem] flex-1">A stronger access point of this network is in range: {{ n.best }} dBm instead of {{ n.rssi }}.</span>
          <Button variant="outline" size="sm" :disabled="!ready || starting || Boolean(moving)" @click="change(n.ssid)">Move to it</Button>
        </div>
      </li>
    </ul>

    <div v-if="canPick && (waiting || heard)" class="mt-4">
      <p class="flex items-center justify-between gap-2 text-xs font-bold text-muted-foreground"><span>Others it hears</span><span v-if="heard" class="font-normal">heard {{ heardAgo }}</span></p>
      <p v-if="waiting && !heard" class="mt-2 text-sm text-muted-foreground" role="status">It is listening. The list appears in a few seconds and keeps itself up to date for a minute.</p>
      <p v-else-if="!around.length" class="mt-2 text-sm text-muted-foreground">Nothing besides the ones it knows. It hears 2.4 GHz networks only.</p>
      <ul v-else class="mt-2 divide-y rounded-xl border" aria-label="Other networks around it">
        <li v-for="n in others" :key="n.ssid" class="px-3 py-2 text-sm">
          <div class="flex items-center gap-2">
            <span class="relative size-5 shrink-0" aria-hidden="true"><Wifi class="absolute inset-0 size-5 opacity-20" /><component :is="bars(n.rssi)" class="absolute inset-0 size-5" :class="tones[signalWords(n.rssi).state]" /></span>
            <div class="min-w-0 flex-1">
              <p class="flex items-center gap-1.5"><span class="truncate font-semibold">{{ n.ssid }}</span><Lock v-if="n.locked" class="size-3 shrink-0 text-muted-foreground" aria-label="needs a password" /></p>
              <p class="text-xs text-muted-foreground">{{ n.rssi }} dBm, {{ signalWords(n.rssi).label }}<template v-if="n.points > 1">, {{ n.points }} access points</template><template v-if="!n.locked">, no password</template></p>
            </div>
            <Button variant="ghost" size="sm" :disabled="!ready || starting || Boolean(moving)" :aria-label="`Join ${n.ssid}`" :aria-expanded="n.locked ? asking === n.ssid : undefined" @click="pickOther(n)">Join</Button>
          </div>
          <form v-if="asking === n.ssid" class="mt-2 flex gap-2" @submit.prevent="change(n.ssid, password)">
            <Input v-model="password" type="password" maxlength="64" :placeholder="`Password of ${n.ssid}`" :aria-label="`Password of ${n.ssid}`" autocomplete="new-password" autofocus />
            <Button type="submit" :disabled="!ready || starting || password.length < 8">Join</Button>
          </form>
        </li>
      </ul>
      <button v-if="around.length > 6" type="button" class="mt-2 text-xs font-semibold text-primary hover:underline" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${around.length}` }}</button>
    </div>

    <form class="mt-4" @submit.prevent="add(false)">
      <p class="text-xs font-bold text-muted-foreground">Type one in</p>
      <div class="mt-2 grid gap-2 sm:grid-cols-2">
        <Input v-model="typed.ssid" maxlength="32" placeholder="Network name" aria-label="Network name" autocomplete="off" />
        <Input v-model="typed.password" type="password" maxlength="64" placeholder="Password" aria-label="Wi-Fi password" autocomplete="new-password" />
      </div>
      <label v-if="several" class="mt-3 flex items-center gap-2 text-sm font-semibold"><Switch v-model="forAll" aria-label="Give it to every robot" /> Give it to every robot</label>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <Button type="submit" variant="secondary" size="sm" :disabled="!canManage || !typed.ssid.trim()"><Plus /> Remember for later</Button>
        <Button v-if="canPick" type="button" variant="outline" size="sm" :disabled="!ready || starting || Boolean(moving) || !typed.ssid.trim()" @click="add(true)">Join now</Button>
        <span class="text-xs text-muted-foreground">Add the one at the office before you take it there.</span>
      </div>
    </form>
  </div>
</template>
