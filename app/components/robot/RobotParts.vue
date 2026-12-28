<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleHelp, CircleMinus, CircleX, LoaderCircle, PlugZap, RotateCcw } from '@lucide/vue'
import { boards } from '~~/shared/boards'
import type { FoundParts, PartKey, PartState, Switch } from '~~/shared/connected'
import { partAbout, partWires, partsOff, standing, summary, switches } from '~~/shared/connected'
import type { Command, CommandRecord, RobotSummary } from '~~/shared/protocol'
import { ago } from '~/lib/time'

// Which parts are really connected: the robot looks at its wires and plays itself two tones. What
// can't answer (the lights, the arms) is shown to the person, who says whether it worked.
const props = defineProps<{ robot: RobotSummary }>()

const can = computed(() => Boolean(props.robot.capabilities.findParts))
const ready = computed(() => can.value && props.robot.online && props.robot.state.mode !== 'rescue')
const url = computed(() => `/api/robots/${props.robot.id}`)
const itsBoard = computed(() => boards.find((b) => b.key === props.robot.board))
const found = ref<FoundParts | null>(null)
const look = ref<CommandRecord | null>(null)
const now = ref(Date.now())
async function load() {
  now.value = Date.now()
  const r = await $fetch<{ found: FoundParts | null; look: CommandRecord | null }>(`${url.value}/connected`).catch(() => null)
  if (r) ({ found: found.value, look: look.value } = r)
}
usePoll(load, 2000)

const starting = ref(false)
// The report comes just before the robot says it is done.
const looking = computed(() => starting.value || (props.robot.online && ['queued', 'sent'].includes(look.value?.status ?? '')))
const failed = computed(() => (!looking.value && look.value?.status === 'failed' && (!found.value || look.value.createdAt > found.value.at) ? look.value.error ?? 'It could not finish.' : ''))
const send = (command: Command) => api<CommandRecord>(`${url.value}/commands`, { method: 'POST', body: command })
async function start() {
  starting.value = true
  trying.value = null
  await send({ type: 'find_parts' })
  await load()
  starting.value = false
}

const mine = computed(() => settingsOf(props.robot.id))
// The likeliest reasons for silence have nothing to do with wires.
const hushed = computed(() => {
  const s = mine.value
  if (!s) return ''
  if (s.sound.muted) return 'It is muted now, so it stays silent apart from this test.'
  if (s.voice.volume === 0) return 'Its volume is at 0 now, so it stays silent apart from this test.'
  return ''
})

const rows = computed(() => (found.value?.parts ?? []).map((p) => {
  const seen = p.state === 'ask' ? found.value!.seen[p.part] : undefined
  const state = standing(p, seen)
  const about = partAbout[p.part]
  const bad = state === 'missing' || state === 'fault'
  const text = seen ? `You said it ${seen.works ? 'works' : 'did nothing'}, ${ago(seen.at)}.` : p.detail
  const off = bad ? switches.find((s) => s.parts.includes(p.part)) : undefined
  return { ...p, state, text, about, bad, off, tip: state === 'missing' ? [about.lost, p.state === 'ask' ? about.wrong : ''].filter(Boolean).join(' ') : state === 'fault' ? about.wrong ?? '' : '', ...(bad ? partWires(p.part, itsBoard.value, props.robot.capabilities, found.value!.pins) : { wires: [], supply: '' }) }
}))
// What it is set up for now: since it looked, something may have been switched on or off.
const offNow = computed(() => partsOff(props.robot.capabilities))
const here = computed(() => rows.value.filter((r) => r.state !== 'off' && !offNow.value.includes(r.part)))
const since = computed(() => found.value && rows.value.some((r) => r.state === 'off' && !offNow.value.includes(r.part)))
const total = computed(() => (found.value ? summary(found.value) : null))
const looks: Record<PartState, { icon: typeof CircleCheck; tone: string; word: string }> = {
  found: { icon: CircleCheck, tone: 'text-good', word: 'Connected' },
  missing: { icon: CircleX, tone: 'text-destructive', word: 'Not found' },
  fault: { icon: CircleAlert, tone: 'text-warn-text', word: 'Something is wrong' },
  ask: { icon: CircleHelp, tone: 'text-primary', word: 'Only you can tell' },
  off: { icon: CircleMinus, tone: 'text-muted-foreground', word: 'Not set up' },
}

// --- parts its program was made without: switched on over Wi-Fi ---
const switchable = computed(() => switches.filter((s) => s.parts.every((p) => offNow.value.includes(p))))
const elsewhere = computed(() => offNow.value.filter((p) => !switches.some((s) => s.parts.includes(p))))
const change = ref<CommandRecord | null>(null)
const waiting = computed(() => Boolean(change.value && (['queued', 'sent'].includes(change.value.status) || !props.robot.online || (change.value.doneAt && now.value - Date.parse(change.value.doneAt) < 15_000))))
async function flip(s: Switch, value: string | boolean) {
  const on = value !== false && value !== 'none'
  const wires = on ? s.parts.map((p) => ({ p, ...partWires(p, itsBoard.value, { [s.key]: value }, found.value?.pins ?? itsBoard.value?.pins ?? {}) })) : []
  const text = on
    ? `${wires.map((w) => `${partAbout[w.p].label}: ${w.wires.map((x) => `${x.from} to ${x.to}, `).join('')}${w.supply}`).join(' ')} The robot restarts and is back in about half a minute.`
    : 'The robot stops using it, restarts and is back in about half a minute.'
  if (!(await confirmIt({ title: `Switch ${s.what} ${on ? 'on' : 'off'}?`, text, yes: on ? 'Switch on and restart' : 'Switch off and restart' }))) return
  change.value = (await api<CommandRecord>(`${url.value}/switch`, { method: 'POST', body: { [s.key]: value } })) ?? null
}
// The robot says no itself when something else is on one of the pins.
usePoll(async () => {
  const c = change.value
  if (!c || ['done', 'failed', 'expired'].includes(c.status)) return
  const list = await $fetch<CommandRecord[]>(`${url.value}/commands`, { query: { limit: 10 } }).catch(() => null)
  change.value = list?.find((x) => x.id === c.id) ?? c
}, 2000)

// --- the ones that can't answer: show it, and ask ---
const trying = ref<PartKey | null>(null)
async function show(part: PartKey) {
  if (await send({ type: 'selftest', part })) trying.value = part
}
async function answer(part: PartKey, works: boolean) {
  const r = await api<{ found: FoundParts | null }>(`${url.value}/connected`, { method: 'POST', body: { part, works } })
  if (!r) return
  found.value = r.found
  trying.value = null
}
</script>

<template>
  <div class="rounded-2xl border px-4 py-4">
    <p class="flex items-center gap-2 font-bold"><PlugZap class="size-4 text-primary" /> What is connected</p>
    <p class="mt-1 text-sm text-pretty text-muted-foreground">The robot checks which of its parts are really there. It plays two short tones and listens for them, so keep it quiet around it for a moment.</p>
    <p v-if="!can" class="mt-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">{{ robot.name }} can do this after its next update, with the button above.</p>
    <div v-else class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button :variant="found ? 'secondary' : 'default'" class="rounded-xl" :disabled="!ready || looking" @click="start"><LoaderCircle v-if="looking" class="animate-spin" /><PlugZap v-else /> {{ looking ? 'Checking…' : found ? 'Check again' : 'Check what is connected' }}</Button>
      <span v-if="!robot.online" class="text-sm text-muted-foreground">{{ robot.name }} is off.</span>
      <span v-else-if="found && !looking" class="text-xs text-muted-foreground">Checked {{ ago(found.at) }}</span>
      <span v-else-if="looking" class="text-xs text-muted-foreground">Up to half a minute.</span>
    </div>
    <p v-if="failed" class="mt-2 text-sm text-destructive" role="alert">That didn't work: {{ failed }}</p>

    <div v-if="found && total" class="mt-4" :class="looking && 'opacity-50'" aria-live="polite">
      <p class="rounded-xl px-3 py-2 text-sm font-semibold text-pretty" :class="total.tone === 'good' ? 'bg-good/10' : 'bg-warn/15'">{{ total.text }}</p>
      <ul class="mt-1 divide-y">
        <li v-for="r in here" :key="r.part" class="flex items-start gap-3 py-3 text-sm">
          <component :is="looks[r.state].icon" class="mt-0.5 size-5 shrink-0" :class="looks[r.state].tone" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-baseline gap-x-2"><b>{{ r.about.label }}</b> <span class="text-xs font-semibold" :class="looks[r.state].tone">{{ looks[r.state].word }}</span></p>
            <p class="text-pretty text-muted-foreground">{{ r.text }}</p>
            <p v-if="r.tip" class="mt-1 text-pretty">{{ r.tip }}</p>
            <p v-if="r.part === 'speaker' && hushed" class="mt-1 font-semibold text-pretty">{{ hushed }}</p>
            <div v-if="r.bad && r.wires.length" class="mt-2 rounded-xl bg-muted/50 px-3 py-2 text-xs">
              <p class="font-bold">Its wires</p>
              <ul class="mt-1 flex flex-wrap gap-x-4 gap-y-1"><li v-for="w in r.wires" :key="w.from">{{ w.from }} to <b class="font-mono">{{ w.to }}</b></li></ul>
              <p class="mt-1 text-muted-foreground">{{ r.supply }}</p>
            </div>
            <button v-if="r.off && r.part !== 'mic'" type="button" class="mt-2 text-left text-xs font-semibold text-primary" :disabled="!ready || looking" @click="flip(r.off, r.off.none)">Not fitted? Switch {{ r.off.what }} off</button>
            <div v-if="trying === r.part" class="mt-2 rounded-xl bg-primary/10 px-3 py-2.5">
              <p class="text-pretty">{{ r.about.look }} <b>{{ r.about.question }}</b></p>
              <div class="mt-2 flex flex-wrap gap-2">
                <Button size="sm" class="rounded-full" @click="answer(r.part, true)">Yes</Button>
                <Button size="sm" variant="outline" class="rounded-full" @click="answer(r.part, false)">No</Button>
                <Button size="sm" variant="ghost" class="rounded-full" :disabled="!ready" @click="show(r.part)"><RotateCcw /> Again</Button>
              </div>
            </div>
          </div>
          <Button v-if="r.about.look && found.parts.some((p) => p.part === r.part && p.state === 'ask') && trying !== r.part" size="sm" variant="outline" class="shrink-0 rounded-full" :disabled="!ready || looking" @click="show(r.part)">Test it</Button>
        </li>
      </ul>
    </div>
    <p v-if="since && !looking" class="mt-2 rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold">Something was switched on since. Check again to see whether it is there.</p>

    <div v-if="switchable.length || elsewhere.length" class="mt-3 border-t pt-3 text-sm">
      <template v-if="switchable.length"><p class="font-bold">Not switched on</p>
      <p class="text-pretty text-muted-foreground">{{ robot.name }} does not use these, even if they are wired up, because its program was made without them.</p></template>
      <ul class="mt-2 space-y-2">
        <li v-for="s in switchable" :key="s.key" class="flex flex-wrap items-center justify-between gap-2">
          <span class="font-semibold">{{ s.label }}</span>
          <span v-if="can" class="flex flex-wrap gap-2"><Button v-for="o in s.on" :key="String(o.value)" size="sm" variant="outline" class="rounded-full" :disabled="!ready || looking || waiting" @click="flip(s, o.value)">{{ o.label }}</Button></span>
        </li>
      </ul>
      <p v-if="elsewhere.length" class="text-xs text-pretty text-muted-foreground" :class="switchable.length ? 'mt-2' : ''">{{ switchable.length ? 'Also not' : 'Not' }} switched on: {{ elsewhere.map((p) => partAbout[p].label.toLowerCase()).join(', ') }}. Those are further down this page.</p>
    </div>
    <p v-if="change" class="mt-3 rounded-xl px-3 py-2 text-sm" :class="change.status === 'failed' ? 'bg-destructive/10' : 'bg-muted/60'" role="status">
      <template v-if="change.status === 'failed'">That can't be done: {{ change.error }}.</template>
      <template v-else-if="change.status === 'done' && robot.online && !waiting">It has restarted. Check again to see what is there.</template>
      <template v-else>One moment, {{ robot.name }} restarts with it.</template>
    </p>
  </div>
</template>
