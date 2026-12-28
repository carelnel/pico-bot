<script setup lang="ts">
import { CircleAlert, CircleCheck, Info, LoaderCircle, Mic, Play, Square, TriangleAlert, Volume2 } from '@lucide/vue'
import { meter, micStep, MIC_SHIFT_MAX, MIC_SHIFT_MIN, shiftOfStep } from '~~/shared/miclevel'
import type { MicFrame, MicReport } from '~~/shared/miclevel'

// How loud a robot hears: say something, see the level, hear what it heard, and take the setting
// that suits it. It used to be a number in a file on the robot.
const { settings, robotId, save } = useSettings({ hold: true })
const { robots } = useRobots()
const robot = computed(() => robots.value?.find((r) => r.id === robotId.value) ?? null)

interface Check { id: number; state: 'waiting' | 'listening' | 'done' | 'failed'; seconds: number; shift: number; levels: MicFrame[]; report: MicReport | null; clip: boolean; problem: string | null }
const check = ref<Check | null>(null)
const starting = ref(false)
const running = computed(() => starting.value || check.value?.state === 'waiting' || check.value?.state === 'listening')
let timer: ReturnType<typeof setTimeout> | undefined
async function look() {
  clearTimeout(timer)
  const answer = await $fetch<{ check: Check | null }>(`/api/robots/${robotId.value}/mic`).catch(() => null)
  if (answer) check.value = answer.check
  if (check.value?.state === 'waiting' || check.value?.state === 'listening') timer = setTimeout(look, 150)
}
watch(robotId, (id) => id && look(), { immediate: true })
onBeforeUnmount(() => {
  clearTimeout(timer)
  stopSound()
})

const seconds = 6
async function listen() {
  stopSound()
  starting.value = true
  const c = await api<Check>(`/api/robots/${robotId.value}/mic`, { method: 'POST', body: { seconds } })
  if (c) {
    check.value = c
    void look()
  }
  starting.value = false
}

// One bar for every reading, as many as the recording will have, so that the picture doesn't jump.
const bars = computed(() => {
  const c = check.value
  const total = Math.ceil(((c?.seconds ?? seconds) * 16000) / 1024)
  return Array.from({ length: total }, (_, i) => {
    const l = c?.levels[i]
    return l ? { high: Math.max(0.03, meter(l.peak)), cut: l.peak >= 32700 } : null
  })
})
const now = computed(() => (check.value?.state === 'listening' ? check.value.levels.at(-1) ?? null : null))

const tones = { fine: 'good', quiet: 'warn', loud: 'warn', noisy: 'warn', unheard: 'warn', dead: 'bad' } as const
const icons = { good: CircleCheck, warn: TriangleAlert, bad: CircleAlert }
const report = computed(() => (check.value?.state === 'done' ? check.value.report : null))
const tone = computed(() => (report.value ? tones[report.value.verdict] : 'warn'))
const better = computed(() => (report.value && report.value.shift !== check.value!.shift ? report.value.shift : null))

/** The setting here, or what the robot said it uses when it has none here. */
const chosen = computed(() => settings.value?.voice.micShift ?? null)
const shift = computed(() => chosen.value ?? check.value?.shift ?? null)
const step = ref(5)
watch(shift, (s) => s !== null && (step.value = micStep(s)), { immediate: true })
async function use(to: number | null) {
  if (await save('voice', { micShift: to }, true)) useToast().good(to === null ? 'Back to what its own file says.' : 'Saved. The robot has it in a few seconds; then try once more.')
}

// Listening back, here or on the robot.
const playing = ref(false)
let sound: HTMLAudioElement | null = null
function stopSound() {
  sound?.pause()
  sound = null
  playing.value = false
}
async function hear() {
  if (playing.value) return stopSound()
  sound = new Audio(`/api/robots/${robotId.value}/mic/clip?${check.value?.id}`)
  sound.onended = stopSound
  playing.value = true
  await sound.play().catch(() => {
    stopSound()
    useToast().bad('The browser could not play it.')
  })
}
const onRobot = ref(false)
async function hearOnRobot() {
  onRobot.value = true
  if (await api(`/api/robots/${robotId.value}/mic/play`, { method: 'POST' })) useToast().good('It plays on the robot now.')
  onRobot.value = false
}

const volume = ref(70)
watch(settings, (s) => s && (volume.value = s.voice.volume), { immediate: true })
const testing = ref(false)
async function testSpeaker() {
  testing.value = true
  if (await api(`/api/robots/${robotId.value}/commands`, { method: 'POST', body: { type: 'selftest', part: 'speaker' } })) useToast().good('Listen: it plays a few notes.')
  testing.value = false
}
const can = computed(() => Boolean(robot.value?.online && robot.value.capabilities.micCheck && robot.value.capabilities.audio !== false))
</script>

<template>
  <div v-if="settings && robots" class="mx-auto max-w-5xl">
    <PageHeader title="Mic & speaker" subtitle="Say something to your robot, see how loud it hears you, and let the portal pick the right setting." />

    <EmptyState v-if="!robot" title="No robot to listen with yet">Pair a robot first. Its microphone and speaker are tested here.<template #action><Button as-child class="rounded-xl"><NuxtLink to="/robots/add">Add a robot</NuxtLink></Button></template></EmptyState>
    <EmptyState v-else-if="robot.virtual" :title="`${robot.name} uses your computer's microphone`" expression="happy">It lives in your browser, so its microphone and speaker are those of this computer. Pick a robot of your own above.</EmptyState>
    <EmptyState v-else-if="robot.capabilities.audio === false" :title="`${robot.name} has no microphone or speaker`">It was set up without them. If you have fitted them since, switch them on on its page, under "What is connected".<template #action><Button as-child class="rounded-xl"><NuxtLink :to="`/robots/${robot.id}?tab=wifi`">Switch them on</NuxtLink></Button></template></EmptyState>

    <div v-else class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
      <Card class="min-w-0 gap-5 px-6">
        <div>
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Mic class="size-5 text-primary" /> Microphone</h2>
          <p class="text-sm text-pretty text-muted-foreground">Stand where you usually talk to it, press the button and say a sentence or two in your normal voice.</p>
        </div>

        <p v-if="!robot.capabilities.micCheck" class="flex gap-3 rounded-2xl bg-muted/60 px-4 py-3 text-sm"><Info class="size-5 shrink-0 text-primary" /><span class="text-pretty">{{ robot.name }} needs its newest update for this. <NuxtLink :to="`/robots/${robot.id}?tab=wifi`" class="font-semibold text-primary">Update it on its page</NuxtLink>.</span></p>

        <div class="relative flex h-36 items-end gap-px overflow-hidden rounded-2xl bg-muted/50 px-3 py-3" role="img" :aria-label="report ? report.title : 'The level of the microphone'">
          <!-- Where a voice should reach. -->
          <div class="absolute inset-x-0 border-y border-dashed border-good/50 bg-good/10" :style="{ bottom: `calc(0.75rem + ${meter(4000) * 100}% * 0.83)`, top: '0.75rem' }" />
          <div v-for="(b, i) in bars" :key="i" class="relative flex-1 rounded-full" :class="!b ? 'bg-muted-foreground/20' : b.cut ? 'bg-destructive' : 'bg-primary'" :style="{ height: b ? `${b.high * 100}%` : '3%' }" />
          <p v-if="check?.state === 'waiting' || starting" class="absolute inset-0 flex items-center justify-center gap-2 bg-card/70 text-sm font-bold"><LoaderCircle class="size-4 animate-spin text-primary" /> The robot gets ready…</p>
        </div>

        <p class="-mt-3 flex items-center gap-2 text-xs text-muted-foreground"><span class="h-3 w-5 rounded-sm border-y border-dashed border-good/50 bg-good/10" aria-hidden="true" /> Where your voice should reach. A red bar means it was cut off.</p>

        <div class="flex flex-wrap items-center gap-2">
          <Button size="lg" class="rounded-xl" :disabled="!can || running" @click="listen"><LoaderCircle v-if="running" class="animate-spin" /><Mic v-else /> {{ check?.state === 'listening' ? 'Speak now' : running ? 'One moment' : report ? 'Listen again' : `Listen for ${seconds} seconds` }}</Button>
          <template v-if="check?.clip && !running">
            <Button variant="outline" class="rounded-xl" @click="hear"><Square v-if="playing" /><Play v-else /> {{ playing ? 'Stop' : 'Play it here' }}</Button>
            <Button variant="outline" class="rounded-xl" :disabled="!robot.online || onRobot" @click="hearOnRobot"><Volume2 /> Play it on the robot</Button>
          </template>
          <span v-if="now" class="text-sm font-semibold text-muted-foreground" aria-hidden="true">{{ meter(now.peak) > 0.78 ? 'Loud and clear' : meter(now.peak) > 0.5 ? 'I hear you' : '…' }}</span>
          <span v-if="!robot.online" class="text-sm text-muted-foreground">{{ robot.name }} is off.</span>
        </div>

        <p v-if="check?.state === 'failed'" class="flex gap-3 rounded-2xl bg-warn/15 px-4 py-3 text-sm"><TriangleAlert class="size-5 shrink-0 text-warn-text" /> {{ check.problem }}</p>
        <div v-if="report" class="flex gap-3 rounded-2xl px-4 py-3 text-sm" :class="{ good: 'bg-good/10', warn: 'bg-warn/15', bad: 'bg-destructive/15' }[tone]" aria-live="polite">
          <component :is="icons[tone]" class="size-5 shrink-0" :class="{ good: 'text-good', warn: 'text-warn-text', bad: 'text-destructive' }[tone]" />
          <div class="min-w-0 space-y-2">
            <p class="font-bold">{{ report.title }}</p>
            <p class="text-pretty text-muted-foreground">{{ report.advice }}</p>
            <Button v-if="better !== null && better !== chosen" size="sm" class="rounded-xl" @click="use(better)">Set the loudness to {{ micStep(better) }}</Button>
            <p v-else-if="better !== null" class="font-semibold">Set to {{ micStep(better) }}. Listen again to see how it does now.</p>
          </div>
        </div>
        <p class="text-xs text-pretty text-muted-foreground">The recording stays on this server for ten minutes and is then thrown away. Nobody works out what was said.</p>
      </Card>

      <div class="min-w-0 space-y-6">
        <Card class="gap-4 px-6">
          <h2 class="text-lg font-extrabold">Loudness of the microphone</h2>
          <Field :label="shift === null ? 'As its own file says' : `${step} of 10`" hint="One step is twice as loud. Too low and it misses words; too high and loud words get cut off.">
            <input v-model.number="step" type="range" :min="micStep(MIC_SHIFT_MAX)" :max="micStep(MIC_SHIFT_MIN)" step="1" class="w-full" aria-label="Loudness of the microphone" :aria-valuetext="`${step} of 10`" @change="use(shiftOfStep(step))">
          </Field>
          <button v-if="chosen !== null" type="button" class="self-start text-xs font-semibold text-primary" @click="use(null)">Use the number in its config.py again</button>
          <p v-if="!robot.capabilities.micCheck" class="text-xs text-muted-foreground">It listens to this once it is updated.</p>
        </Card>
        <Card class="gap-4 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Volume2 class="size-5 text-primary" /> Speaker</h2>
          <Field :label="`Volume: ${volume}%`" hint="The same volume as on Sound & alerts and the knob.">
            <input v-model.number="volume" type="range" min="0" max="100" step="5" class="w-full" aria-label="Volume" @change="save('voice', { volume }, true)">
          </Field>
          <div><Button variant="outline" class="rounded-xl" :disabled="!robot.online || testing" @click="testSpeaker"><LoaderCircle v-if="testing" class="animate-spin" /><Play v-else /> Play a few notes</Button></div>
          <p class="text-xs text-pretty text-muted-foreground">Hear nothing at all? <NuxtLink to="/help#no-sound" class="font-semibold text-primary">It doesn't speak</NuxtLink> on the Help page starts from there.</p>
        </Card>
      </div>
    </div>
  </div>
  <PageLoading v-else />
</template>
