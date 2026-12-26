<script setup lang="ts">
import { AudioLines, CircleAlert, CircleCheck, Download, ExternalLink, LoaderCircle, Mic, Radio, Sparkles, Square, Trash2, Type, Upload, Volume2, Wand2 } from '@lucide/vue'
import { clone } from '~/lib/utils'
import { ago as timeAgo } from '~/lib/time'
import type { Settings } from '~~/shared/settings'
import { wakePhraseIdeas, wakePresets } from '~~/shared/wake'

interface WakeInfo {
  speechOnline: boolean
  available: boolean
  port: number
  models: { key: string; label: string; builtIn: boolean; installed: boolean; sizeKb?: number }[]
  sessions: { robotId: string; since: string; lastWake: string | null; lastHeard: string | null; upstream: string; error: string | null }[]
}

const { settings, robotId, save } = useSettings({ hold: true })
const wake = ref<Settings['wake'] | null>(null)
watch(settings, (s) => s && !wake.value && (wake.value = clone(s.wake)), { immediate: true })
const changed = computed(() => settings.value && wake.value && JSON.stringify(settings.value.wake) !== JSON.stringify(wake.value))
// Robots by name, not by their id. Two robots that answer to the same word both wake up: worth a line.
const { robots } = useRobots()
const nameOf = (id: string) => robots.value?.find((r) => r.id === id)?.name ?? id
const name = computed(() => (robotId.value ? nameOf(robotId.value) : 'your robot'))
const wordOf = (w: Settings['wake']) => (w.engine === 'whisper' ? w.phrase.trim().toLowerCase() : w.model)
const sameWord = computed(() => (robots.value ?? []).filter((r) => {
  const w = r.id === robotId.value ? null : settingsOf(r.id)?.wake
  return w?.enabled && wake.value?.enabled && wordOf(w) === wordOf(wake.value)
}))
const info = ref<WakeInfo | null>(null)
async function refresh() {
  info.value = (await $fetch<WakeInfo>('/api/wake').catch(() => null)) ?? info.value
}
usePoll(refresh, 5000)
const customModels = computed(() => info.value?.models.filter((m) => !m.builtIn) ?? [])
const session = computed(() => info.value?.sessions.find((s) => s.robotId === robotId.value))
const installed = (key: string) => info.value?.models.find((m) => m.key === key)?.installed

const busy = ref<string | null>(null)
async function download(key: string) {
  busy.value = key
  if (await api(`/api/wake/models/${key}`, { method: 'POST' })) await refresh()
  busy.value = null
}

// Upload a trained model
const fileInput = ref<HTMLInputElement | null>(null)
async function upload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file || !wake.value) return
  busy.value = 'upload'
  const r = await api<{ key: string }>(`/api/wake/models/custom?name=${encodeURIComponent(file.name)}`, { method: 'PUT', body: file, headers: { 'content-type': 'application/octet-stream' } })
  busy.value = null
  if (fileInput.value) fileInput.value.value = ''
  if (!r) return
  await refresh()
  wake.value.engine = 'openwakeword'
  wake.value.model = r.key
  useToast().good('Model uploaded. Save to start using it.')
}
async function removeModel(key: string) {
  if (!(await confirmIt({ title: 'Delete this wake word model?', text: 'The file is removed from the server. You can upload it again later.', yes: 'Delete', danger: true }))) return
  if (await api(`/api/wake/models/custom/${encodeURIComponent(key.slice(7))}`, { method: 'DELETE' })) {
    await refresh()
    if (wake.value?.model === key) wake.value.model = 'hey_jarvis'
  }
}

// Testing: with the browser's microphone, or with Piper saying it
const result = ref<{ engine: string; detected: boolean; score?: number; threshold?: number; heard?: string } | null>(null)
const query = computed(() => {
  const w = wake.value!
  return new URLSearchParams({ ...(robotId.value ? { robot: robotId.value } : {}), engine: w.engine, model: w.model, phrase: w.phrase, sensitivity: String(w.sensitivity) }).toString()
})
const wakeText = computed(() => {
  const w = wake.value
  if (!w) return ''
  if (w.engine === 'whisper') return w.phrase
  return info.value?.models.find((m) => m.key === w.model)?.label ?? wakePresets.find((p) => p.key === w.model)?.label ?? w.model
})
async function piperSays() {
  busy.value = 'piper'
  result.value = (await api<typeof result.value>(`/api/wake/test?${query.value}&say=${encodeURIComponent(wakeText.value)}`, { method: 'POST' })) ?? null
  busy.value = null
}
const recording = ref(false)
let recorder: MediaRecorder | null = null
async function record() {
  if (recording.value) return recorder?.stop()
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    useToast().bad('The browser can\'t use the microphone here. Browsers only allow it on https or on localhost.')
    return
  }
  const chunks: Blob[] = []
  recorder = new MediaRecorder(stream)
  recorder.ondataavailable = (e) => chunks.push(e.data)
  recorder.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop())
    recording.value = false
    busy.value = 'mic'
    const blob = new Blob(chunks, { type: recorder?.mimeType })
    result.value = (await api<typeof result.value>(`/api/wake/test?${query.value}`, { method: 'POST', body: blob, headers: { 'content-type': 'application/octet-stream' } })) ?? null
    busy.value = null
  }
  result.value = null
  recorder.start()
  recording.value = true
  setTimeout(() => recorder?.state === 'recording' && recorder.stop(), 3000)
}

const sensitivityLabel = computed(() => {
  const s = wake.value?.sensitivity ?? 0.5
  return s < 0.35 ? 'Hard to wake (few false alarms)' : s > 0.65 ? 'Wakes easily (more false alarms)' : 'Balanced'
})
const ago = (iso: string | null) => (iso ? timeAgo(iso) : 'not yet')
</script>

<template>
  <div v-if="wake">
    <PageHeader eyebrow="Listening" title="Wake word" subtitle="Call your robot by name instead of pressing a button. The robot streams its microphone to your server, and the server listens for the word. Nothing leaves your network.">
      <SaveBar :changed="changed" :save="async () => Boolean(await save('wake', wake!))" :undo="() => settings && (wake = clone(settings.wake))" />
    </PageHeader>

    <!-- Status -->
    <Card class="mb-6 flex-row flex-wrap items-center gap-4 px-6 py-4">
      <component :is="info?.available && wake.enabled ? CircleCheck : CircleAlert" class="size-8 shrink-0" :class="info?.available ? 'text-good' : 'text-warn-text'" />
      <div class="min-w-48 flex-1">
        <p class="font-bold">
          <template v-if="info === null">Checking…</template>
          <template v-else-if="!info.speechOnline">The speech service isn't answering</template>
          <template v-else-if="!info.available">openWakeWord isn't installed on the server yet</template>
          <template v-else-if="!settings?.wake.enabled">Wake word is off</template>
          <template v-else-if="session">{{ name }} is listening for “{{ wakeText }}”</template>
          <template v-else>Wake word is on, but {{ name }} isn't connected for it right now</template>
        </p>
        <p class="text-sm text-muted-foreground">
          <template v-if="info && !info.available && info.speechOnline">Run <code class="rounded bg-muted px-1">update --force</code> on the server to install it.</template>
          <template v-else-if="session">Last woke {{ ago(session.lastWake) }}<template v-if="session.lastHeard">, heard “{{ session.lastHeard }}”</template>.</template>
          <template v-else>It connects to port {{ info?.port ?? 8097 }} on this server, and needs a microphone.</template>
        </p>
        <p v-if="sameWord.length" class="mt-1 text-sm">{{ sameWord.map((r) => r.name).join(' and ') }} {{ sameWord.length > 1 ? 'answer' : 'answers' }} to the same word: in one room they wake together. Give each its own word to call them apart.</p>
      </div>
      <label class="flex items-center gap-3 text-sm font-bold">Wake word <Switch v-model="wake.enabled" /></label>
    </Card>

    <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div class="space-y-6">
        <!-- Engine -->
        <Card class="gap-5 px-6">
          <h2 class="text-lg font-extrabold">Which word?</h2>
          <div class="grid gap-3 md:grid-cols-2">
            <button type="button" class="rounded-2xl border p-4 text-left transition-colors" :class="wake.engine === 'openwakeword' ? 'border-primary bg-primary/10' : 'hover:border-primary/50'" @click="wake.engine = 'openwakeword'">
              <p class="flex items-center gap-2 font-extrabold"><Radio class="size-4 text-primary" /> A trained wake word</p>
              <p class="mt-1 text-sm text-muted-foreground">openWakeWord: a tiny model made for one word. Quick to react, very light on the server, few false alarms. Pick a ready-made one, or upload one trained for your own word.</p>
            </button>
            <button type="button" class="rounded-2xl border p-4 text-left transition-colors" :class="wake.engine === 'whisper' ? 'border-primary bg-primary/10' : 'hover:border-primary/50'" @click="wake.engine = 'whisper'">
              <p class="flex items-center gap-2 font-extrabold"><Type class="size-4 text-primary" /> Any phrase you type</p>
              <p class="mt-1 text-sm text-muted-foreground">Whisper listens to each short burst of talk and checks it for your phrase. Works today for any name, like “Hey Pico”. Slower to react, busier server when people talk nearby.</p>
            </button>
          </div>

          <template v-if="wake.engine === 'openwakeword'">
            <Field label="Ready-made words" hint="Download once (a few MB); they work for any voice and accent.">
              <div class="grid gap-2 sm:grid-cols-2">
                <div v-for="p in wakePresets" :key="p.key" class="flex items-center gap-2 rounded-xl border px-3 py-2" :class="wake.model === p.key ? 'border-primary bg-primary/10' : ''">
                  <button type="button" class="min-w-0 flex-1 text-left" @click="wake.model = p.key">
                    <p class="text-sm font-bold">“{{ p.label }}”</p>
                    <p class="text-xs text-muted-foreground">{{ p.note }}</p>
                  </button>
                  <Button v-if="info?.available && !installed(p.key)" size="icon" variant="ghost" :aria-label="`Download ${p.label}`" :disabled="busy === p.key" @click="download(p.key)">
                    <LoaderCircle v-if="busy === p.key" class="animate-spin" /><Download v-else />
                  </Button>
                </div>
              </div>
            </Field>
            <Field label="Your own trained words" hint="Upload the .onnx file from the training notebook (see “Your own word” on the right).">
              <div class="space-y-2">
                <div v-for="m in customModels" :key="m.key" class="flex items-center gap-2 rounded-xl border px-3 py-2" :class="wake.model === m.key ? 'border-primary bg-primary/10' : ''">
                  <button type="button" class="min-w-0 flex-1 text-left" @click="wake.model = m.key">
                    <p class="text-sm font-bold">“{{ m.label }}”</p>
                    <p class="text-xs text-muted-foreground">{{ m.key.slice(7) }} · {{ m.sizeKb }} KB</p>
                  </button>
                  <Button size="icon" variant="ghost" class="text-destructive" aria-label="Delete model" @click="removeModel(m.key)"><Trash2 /></Button>
                </div>
                <input ref="fileInput" type="file" accept=".onnx" class="hidden" @change="upload" />
                <Button variant="outline" class="rounded-xl" :disabled="busy === 'upload' || !info?.available" @click="fileInput?.click()">
                  <LoaderCircle v-if="busy === 'upload'" class="animate-spin" /><Upload v-else /> Upload a model (.onnx)
                </Button>
              </div>
            </Field>
          </template>

          <template v-else>
            <Field label="Wake phrase" hint="Two or three syllables or more works best. Unusual names are fine: they're matched by sound, so “Hey Peeko” still counts.">
              <Input v-model="wake.phrase" maxlength="40" placeholder="Hey Pico" />
              <div class="mt-2 flex flex-wrap gap-1.5">
                <button v-for="idea in wakePhraseIdeas" :key="idea" type="button" class="rounded-full border px-2.5 py-0.5 text-xs font-semibold hover:border-primary hover:text-primary" @click="wake.phrase = idea">{{ idea }}</button>
              </div>
            </Field>
          </template>
        </Card>

        <!-- Behaviour -->
        <Card class="gap-5 px-6">
          <h2 class="text-lg font-extrabold">How it listens</h2>
          <Field :label="`Sensitivity: ${sensitivityLabel}`" hint="Too many false wake-ups? Turn it down. Has to be shouted? Turn it up.">
            <input v-model.number="wake.sensitivity" type="range" min="0.1" max="0.9" step="0.05" class="w-full" />
          </Field>
          <p class="text-sm text-muted-foreground">After the wake word it listens until you stop talking. How long a pause counts as finished, and the longest it listens at all, are set under <NuxtLink :to="{ path: '/voice', query: $route.query }" class="font-semibold text-primary underline-offset-4 hover:underline">Voice</NuxtLink>, and hold for the talk button too. So are the <NuxtLink :to="{ path: '/voice', query: $route.query, hash: '#listening-tones' }" class="font-semibold text-primary underline-offset-4 hover:underline">sounds it makes</NuxtLink> when it starts and stops listening.</p>
          <Field label="Tone when it hears the wake word" hint="The “I'm listening” sound. Off: it only looks up." inline><Switch v-model="wake.chime" /></Field>
          <Field label="Start a conversation" hint="Called by its name, it listens again after every answer, without the wake word, until you say nothing or “that's all”. Off: one question each time." inline><Switch v-model="wake.followUp" /></Field>
        </Card>

        <WakeLog v-if="robotId" :robot-id="robotId" :name="name" :wake="wake" @sensitivity="(value) => wake && (wake.sensitivity = value)" />

        <!-- Robots -->
        <Card v-if="info?.sessions.length" class="gap-3 px-6">
          <h2 class="text-lg font-extrabold">Robots listening now</h2>
          <div v-for="s in info.sessions" :key="s.robotId" class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-3 py-2 text-sm">
            <AudioLines class="size-4 text-primary" />
            <span class="font-bold">{{ nameOf(s.robotId) }}</span>
            <span class="text-muted-foreground">last woke {{ ago(s.lastWake) }}</span>
            <span v-if="s.lastHeard" class="text-muted-foreground">heard “{{ s.lastHeard }}”</span>
            <Badge v-if="s.error" tone="bad">{{ s.error }}</Badge>
          </div>
        </Card>
      </div>

      <!-- Side: try it, and how custom words work -->
      <div class="space-y-6">
        <Card class="gap-4 px-5">
          <h3 class="flex items-center gap-2 font-extrabold"><Wand2 class="size-4 text-primary" /> Try it</h3>
          <p class="text-sm text-muted-foreground">Uses the settings on this page, saved or not.</p>
          <div class="flex flex-wrap gap-2">
            <Button :variant="recording ? 'destructive' : 'default'" class="rounded-full" :disabled="busy === 'mic' || !info?.available" @click="record">
              <Square v-if="recording" /><LoaderCircle v-else-if="busy === 'mic'" class="animate-spin" /><Mic v-else />
              {{ recording ? 'Stop' : `Say “${wakeText}”` }}
            </Button>
            <Button variant="outline" class="rounded-full" :disabled="busy === 'piper' || !info?.available" @click="piperSays">
              <LoaderCircle v-if="busy === 'piper'" class="animate-spin" /><Volume2 v-else /> Let Piper say it
            </Button>
          </div>
          <div v-if="result" class="rounded-2xl px-4 py-3 text-sm" :class="result.detected ? 'bg-good/15' : 'bg-warn/15'">
            <p class="font-bold">{{ result.detected ? 'Heard the wake word!' : 'Didn\'t wake' }}</p>
            <p v-if="result.engine === 'openwakeword'" class="text-muted-foreground">Score {{ result.score?.toFixed(2) }} (wakes at {{ result.threshold }})</p>
            <p v-else class="text-muted-foreground">Whisper heard “{{ result.heard || '…nothing' }}”</p>
          </div>
        </Card>

        <Card class="gap-3 px-5">
          <h3 class="flex items-center gap-2 font-extrabold"><Sparkles class="size-4 text-primary" /> Your own word</h3>
          <p class="text-sm text-muted-foreground">You don't need to record yourself saying it. openWakeWord learns a word from thousands of made-up voices (from Piper), mixed with background noise.</p>
          <ol class="list-decimal space-y-1.5 pl-5 text-sm">
            <li>Open the training notebook in Google Colab (free; it borrows a Google GPU).</li>
            <li>Type your word, spelled how it sounds (“hey peeko”), and run every step. It takes about an hour.</li>
            <li>Download the <strong>.onnx</strong> file it makes and upload it here.</li>
          </ol>
          <a href="https://colab.research.google.com/drive/1q1oe2zOyZp7UsB3jJiQ1IFn8z5YfjwEb?usp=sharing" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">Open the training notebook <ExternalLink class="size-3.5" /></a>
          <p class="text-xs text-muted-foreground">Until then, “Any phrase you type” works for any word straight away.</p>
        </Card>
      </div>
    </div>
  </div>
  <PageLoading v-else />
</template>
