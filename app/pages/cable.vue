<script setup lang="ts">
import { ArrowDownToLine, CircleAlert, CircleCheck, Copy, Download, FlaskConical, LoaderCircle, Play, RotateCw, Send, Stethoscope, Trash2, Unplug, Usb, Wrench } from '@lucide/vue'
import { answersTo } from '~~/shared/cable'
import type { Board } from '~~/shared/boards'
import { boardTests } from '~~/shared/help'

// What a robot says over its USB cable, with what it means; and the things that are easiest with the
// cable in: checking its parts, trying one part with a board test, putting a new program on.
const cable = useCable()
const { state, trouble, canUse, heard, error, program, done } = cable
const connected = computed(() => ['watching', 'waiting', 'testing', 'stopped'].includes(state.value))
const connecting = ref(false)
async function connect() {
  connecting.value = true
  await cable.connect()
  connecting.value = false
}
const words = computed(() => ({ off: 'Not connected', watching: 'Listening to it', waiting: 'Waiting for it to come back', working: 'Setting up a board', testing: `Running: ${program.value?.title ?? 'a test'}`, stopped: 'Its program is stopped' })[state.value])

// The text, kept at the end while it grows, unless somebody scrolled up to read.
const log = ref<HTMLElement>()
let atEnd = true
const onScroll = () => log.value && (atEnd = log.value.scrollHeight - log.value.scrollTop - log.value.clientHeight < 40)
watch(heard, async () => {
  if (!atEnd) return
  await nextTick()
  log.value?.scrollTo({ top: log.value.scrollHeight })
})
const text = computed(() => [...heard.value.lines, heard.value.rest].join('\n').trimEnd())
async function copy() {
  await navigator.clipboard.writeText(text.value)
  useToast().good('Copied.')
}

const answers = computed(() => (state.value === 'testing' && heard.value.question ? answersTo(heard.value.question) : null))
const typed = ref('')
async function send(value: string) {
  await cable.answerTest(value)
  typed.value = ''
}

const parts = [
  { key: 'screen', label: 'Screen' }, { key: 'chest', label: 'Chest' }, { key: 'speaker', label: 'Speaker' }, { key: 'mic', label: 'Microphone' }, { key: 'arms', label: 'Arms' },
  { key: 'sensor', label: 'Presence sensor' }, { key: 'knob', label: 'Knob' }, { key: 'touch', label: 'Head touch' }, { key: 'button', label: 'Talk button' }, { key: 'buttons', label: 'Touch buttons' },
]
// The questions come up in the first card.
const first = ref<HTMLElement>()
function run(title: string, code: string) {
  first.value?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  return cable.run(title, code)
}
const checkUp = (part?: { key: string; label: string }) => run(part ? `Check-up: ${part.label.toLowerCase()}` : 'Check-up', `import checkup\ncheckup.run(${part ? `'${part.key}'` : ''})\n`)

// The board tests are filled in for a board and its pins: those of Build & flash, unless another is picked.
const boards = ref<Board[]>([])
const boardKey = ref('firebeetle2_s3')
const pins = ref<Record<string, number>>({})
onMounted(async () => {
  boards.value = (await $fetch<{ boards: Board[] }>('/api/firmware/meta').catch(() => null))?.boards ?? []
  try {
    const saved = JSON.parse(localStorage.getItem('pico-bot-firmware') ?? '{}') as { board?: string; pins?: Record<string, number> }
    if (saved.board) boardKey.value = saved.board
    pins.value = saved.pins ?? {}
  } catch { /* the standard pins */ }
})
watch(boardKey, (_, old) => old !== 'firebeetle2_s3' && (pins.value = {}))
async function boardTest(file: string, title: string) {
  const tests = await api<{ file: string; source: string }[]>('/api/boardtests', { query: { board: boardKey.value, pins: JSON.stringify(pins.value) } })
  const test = tests?.find((t) => t.file === file)
  if (test) await run(title, test.source)
}

async function update() {
  const files = $fetch<{ files: { name: string; content: string }[] }>('/api/firmware/program', { query: { format: 'files' } }).then((r) => r.files)
  files.catch(() => {})
  // (The kind of board makes no difference here: whatever holds a robot gets its program.)
  await cable.setUpBoard({ family: boards.value.find((b) => b.key === boardKey.value)?.family ?? 'esp32s3', files: () => files, onlyProgram: true, image: fetchMicropython })
}
const quiet = computed(() => state.value === 'watching' && !heard.value.lines.length)
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <PageHeader title="USB cable" subtitle="Plug a robot into this computer and see what it is doing, in plain words. For a robot that doesn't show up, or a part that stays dark.">
      <Button v-if="connected" variant="outline" class="rounded-xl" @click="cable.letGo()"><Unplug /> Let go of the cable</Button>
    </PageHeader>

    <CableGate v-if="trouble" :trouble="trouble" class="mb-6" />

    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
      <div class="min-w-0 space-y-6">
        <Card class="gap-5 px-6">
          <div ref="first" class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="flex items-center gap-2 text-lg font-extrabold"><Usb class="size-5 text-primary" /> What it is doing</h2>
            <span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" :class="connected ? 'bg-good/15 text-good' : 'bg-muted text-muted-foreground'"><LoaderCircle v-if="state === 'waiting' || state === 'testing'" class="size-3.5 animate-spin" /> {{ words }}</span>
          </div>
          <template v-if="!connected && state !== 'working'">
            <p class="text-sm text-pretty text-muted-foreground">Use a USB <b>data</b> cable, straight into this computer. The robot may stay in its body and keep its own power supply. Close Thonny if it is open: only one program can use the cable.</p>
            <div><Button size="lg" class="rounded-xl" :disabled="!canUse || connecting" @click="connect"><LoaderCircle v-if="connecting" class="animate-spin" /><Usb v-else /> Connect</Button></div>
          </template>
          <CableStory v-if="connected && !program" />
          <p v-if="quiet" class="text-sm text-pretty text-muted-foreground">It says nothing right now, which is normal for a robot that is up and running. Press <b>Start it again</b> to follow it from the beginning.</p>
          <p v-if="program && state !== 'testing'" class="flex items-center gap-2 text-sm font-semibold"><component :is="program.ended === 'yes' ? CircleCheck : CircleAlert" class="size-5" :class="program.ended === 'yes' ? 'text-good' : 'text-warn-text'" /> {{ program.title }} {{ program.ended === 'yes' ? 'has finished. What it found is below.' : 'stopped before the end. The last lines below say why.' }}</p>
          <CableWork v-if="state === 'working'" />
          <div v-else-if="error" class="flex gap-3 rounded-2xl bg-destructive/15 px-4 py-3 text-sm" role="alert"><CircleAlert class="size-5 shrink-0 text-destructive" /><p class="text-pretty">{{ error }}</p></div>

          <!-- A program that waits for an answer. -->
          <div v-if="state === 'testing' && heard.question" class="space-y-3 rounded-2xl border border-primary/40 bg-primary/10 p-4" aria-live="polite">
            <p class="font-bold text-pretty">{{ heard.question.replace(/\[y\/N\]$|(, then )?Enter = yes.*$|Enter to go on, r to try again:$|Type l \(left\).*$/, '').trim() || 'Go on?' }}</p>
            <div v-if="answers" class="flex flex-wrap gap-2">
              <Button v-for="(a, i) in answers" :key="a.label" :variant="i ? 'outline' : 'default'" class="rounded-xl" @click="send(a.send)">{{ a.label }}</Button>
            </div>
            <form v-else class="flex gap-2" @submit.prevent="send(typed)">
              <Input v-model="typed" aria-label="Your answer" :type="/password/i.test(heard.question) ? 'password' : 'text'" autocomplete="off" />
              <Button type="submit" class="rounded-xl"><Send /> Send</Button>
            </form>
          </div>

          <div v-if="connected" class="flex flex-wrap gap-2">
            <Button v-if="state !== 'testing'" variant="outline" class="rounded-xl" :disabled="state === 'waiting'" @click="cable.restart()"><Play v-if="state === 'stopped'" /><RotateCw v-else /> {{ state === 'stopped' ? 'Start the robot' : 'Start it again' }}</Button>
            <Button v-else variant="outline" class="rounded-xl" @click="cable.stopTest()">Stop the test</Button>
          </div>
        </Card>

        <Card class="gap-3 px-6">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-lg font-extrabold">Its own words</h2>
            <div class="flex gap-1">
              <Button variant="ghost" size="sm" :disabled="!text" @click="copy"><Copy /> Copy</Button>
              <Button variant="ghost" size="sm" :disabled="!text || state === 'testing'" @click="cable.clear()"><Trash2 /> Clear</Button>
            </div>
          </div>
          <pre ref="log" class="h-80 overflow-auto rounded-xl bg-[#0d1117] p-4 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[#c9d1d9]" tabindex="0" aria-label="What the robot printed" @scroll="onScroll">{{ text || 'Nothing yet.' }}</pre>
          <p class="text-xs text-pretty text-muted-foreground">Kept on this page only. Asking somebody for help? Copy it and take out the name of your Wi-Fi first.</p>
        </Card>
      </div>

      <div class="min-w-0 space-y-6">
        <Card class="gap-4 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Stethoscope class="size-5 text-primary" /> Check its parts</h2>
          <p class="text-sm text-pretty text-muted-foreground">Shows or plays something on every part and asks whether it worked. For one that didn't, it names the wires. For a robot whose files are on the board.</p>
          <div><Button class="rounded-xl" :disabled="!connected || ['testing', 'waiting'].includes(state)" @click="checkUp()"><Stethoscope /> Check everything</Button></div>
          <div class="flex flex-wrap gap-1.5">
            <button v-for="p in parts" :key="p.key" type="button" class="rounded-full border px-3 py-1 text-xs font-semibold hover:border-primary/50 disabled:opacity-50" :disabled="!connected || ['testing', 'waiting'].includes(state)" @click="checkUp(p)">{{ p.label }}</button>
          </div>
        </Card>

        <Card class="gap-4 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><FlaskConical class="size-5 text-primary" /> Board tests</h2>
          <p class="text-sm text-pretty text-muted-foreground">Try one part while you wire it. They need nothing on the board but MicroPython, and find swapped wires. <NuxtLink to="/help#board-tests" class="font-semibold text-primary">What each one does</NuxtLink></p>
          <Field label="The board">
            <Select v-model="boardKey" aria-label="The board on the cable"><option v-for="b in boards" :key="b.key" :value="b.key">{{ b.label }}</option></Select>
          </Field>
          <ul class="space-y-1">
            <li v-for="(t, i) in boardTests" :key="t.file">
              <button type="button" class="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left text-sm font-semibold hover:bg-accent disabled:opacity-50" :disabled="!connected || ['testing', 'waiting'].includes(state)" :title="t.about" @click="boardTest(t.file, t.title)">
                <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs text-primary">{{ i + 1 }}</span><span class="flex-1">{{ t.title }}</span><Play class="size-3.5 text-muted-foreground" />
              </button>
            </li>
          </ul>
        </Card>

        <Card class="gap-4 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Download class="size-5 text-primary" /> Put the newest program on</h2>
          <p class="text-sm text-pretty text-muted-foreground">For a robot that is too old to update over Wi-Fi, or one that no longer starts. Its name, Wi-Fi, pins and pairing stay.</p>
          <div><Button variant="outline" class="rounded-xl" :disabled="!canUse || ['working', 'testing'].includes(state)" @click="update"><ArrowDownToLine /> Update it over the cable</Button></div>
          <p v-if="done === 'updated'" class="flex items-center gap-2 text-sm font-semibold"><CircleCheck class="size-5 text-good" /> The new program is on it.</p>
          <p class="flex gap-2 text-xs text-pretty text-muted-foreground"><Wrench class="size-4 shrink-0" /> <span>A new or empty board: <NuxtLink to="/firmware" class="font-semibold text-primary">Build &amp; flash</NuxtLink> sets it up from the start.</span></p>
        </Card>
      </div>
    </div>
  </div>
</template>
