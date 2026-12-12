<script setup lang="ts">
import { clone } from '~/lib/utils'
import { CircleCheck, CircleAlert, Download, Ear, LoaderCircle, Mic, Play, Search, Square, Volume2 } from '@lucide/vue'
import type { Settings } from '~~/shared/settings'

interface Voice {
  key: string
  name: string
  quality?: string
  language?: string
  languageName?: string
  region?: string
  speakers: number
  speakerNames: string[]
  sizeMb?: number
  installed: boolean
}

const { settings, save } = useSettings()
const voice = ref<Settings['voice'] | null>(null)
watch(settings, (s) => s && !voice.value && (voice.value = clone(s.voice)), { immediate: true })

const status = ref<{ ok: boolean; url: string; detail?: { whisperLoaded?: string[]; voicesInstalled?: string[] } } | null>(null)
const voices = ref<Voice[]>([])
const loadingVoices = ref(true)
onMounted(async () => {
  status.value = await $fetch<typeof status.value>('/api/speech/status').catch(() => null)
  const v = await $fetch<{ voices: Voice[] }>('/api/speech/voices').catch(() => null)
  voices.value = v?.voices ?? []
  loadingVoices.value = false
})

const whisperModels = [
  { value: 'tiny', label: 'Tiny', note: '75 MB · fastest, rough' },
  { value: 'base', label: 'Base', note: '145 MB · quick, good for short questions' },
  { value: 'small', label: 'Small', note: '480 MB · better accuracy, slower' },
  { value: 'medium', label: 'Medium', note: '1.5 GB · needs a strong CPU' },
  { value: 'distil-large-v3', label: 'Distil large', note: '1.5 GB · English only, accurate' },
  { value: 'large-v3', label: 'Large', note: '3 GB · best, slow on a CPU' },
]
const languages = [
  ['auto', 'Detect automatically'], ['en', 'English'], ['af', 'Afrikaans'], ['nl', 'Dutch'], ['de', 'German'], ['fr', 'French'], ['es', 'Spanish'],
  ['pt', 'Portuguese'], ['it', 'Italian'], ['zu', 'Zulu (limited)'], ['xh', 'Xhosa (limited)'], ['sw', 'Swahili'], ['pl', 'Polish'], ['sv', 'Swedish'],
  ['ru', 'Russian'], ['uk', 'Ukrainian'], ['tr', 'Turkish'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'],
]

// Voice browser
const filter = ref('')
const langFilter = ref('en')
const languagesAvailable = computed(() => {
  const m = new Map<string, string>()
  for (const v of voices.value) if (v.language) m.set(v.language.split('_')[0]!, v.languageName ?? v.language)
  return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]))
})
const shown = computed(() =>
  voices.value.filter(
    (v) =>
      (!langFilter.value || v.language?.startsWith(`${langFilter.value}_`) || v.language === langFilter.value || (!v.language && langFilter.value === '')) &&
      (!filter.value || `${v.name} ${v.region} ${v.key}`.toLowerCase().includes(filter.value.toLowerCase())),
  ),
)
const current = computed(() => voices.value.find((v) => v.key === voice.value?.ttsVoice))

const busy = ref<string | null>(null)
const sample = ref('Hi! I\'m your little desk robot. Shall we get some work done?')
let audio: HTMLAudioElement | null = null
async function preview(key: string, speaker?: number) {
  busy.value = key
  try {
    const blob = await $fetch<Blob>('/api/speech/say', { method: 'POST', body: { text: sample.value, voice: key, speaker: speaker ?? 0, speed: voice.value?.speed }, responseType: 'blob' })
    audio?.pause()
    audio = new Audio(URL.createObjectURL(blob))
    audio.volume = (voice.value?.volume ?? 70) / 100
    await audio.play()
    const v = voices.value.find((x) => x.key === key)
    if (v) v.installed = true
  } catch (error) {
    useToast().bad(errorText(error))
  }
  busy.value = null
}
function choose(v: Voice) {
  if (!voice.value) return
  voice.value.ttsVoice = v.key
  voice.value.speaker = 0
}
async function preloadWhisper() {
  busy.value = 'whisper'
  const r = await api<{ seconds: number }>('/api/speech/whisper', { method: 'POST', body: { model: voice.value?.sttModel } })
  if (r) useToast().good(`Whisper ${voice.value?.sttModel} is ready (took ${r.seconds} s).`)
  busy.value = null
}

// Trying Whisper with the browser's microphone
const recording = ref(false)
const heard = ref<string | null>(null)
let recorder: MediaRecorder | null = null
async function toggleRecord() {
  if (recording.value) {
    recorder?.stop()
    return
  }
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
    busy.value = 'listen'
    const blob = new Blob(chunks, { type: recorder?.mimeType })
    const r = await api<{ text: string; language?: string }>(`/api/speech/listen?model=${voice.value?.sttModel}&language=${voice.value?.language}`, { method: 'POST', body: blob, headers: { 'content-type': blob.type || 'application/octet-stream' } })
    heard.value = r ? r.text || '(heard nothing)' : null
    busy.value = null
  }
  recorder.start()
  recording.value = true
  heard.value = null
  setTimeout(() => recorder?.state === 'recording' && recorder.stop(), (voice.value?.recordSeconds ?? 5) * 1000)
}

const changed = computed(() => settings.value && voice.value && JSON.stringify(settings.value.voice) !== JSON.stringify(voice.value))
</script>

<template>
  <div v-if="voice">
    <PageHeader eyebrow="Speech" title="Voice" subtitle="How your robots hear (Whisper) and how they sound (Piper). Both run on your own server; nothing is sent to the cloud.">
      <Button size="lg" class="rounded-xl" :disabled="!changed" @click="save('voice', voice!)">Save changes</Button>
    </PageHeader>

    <Card class="mb-6 flex-row items-center gap-4 px-6 py-4">
      <component :is="status?.ok ? CircleCheck : CircleAlert" class="size-8 shrink-0" :class="status?.ok ? 'text-good' : 'text-warn'" />
      <div class="min-w-0 flex-1">
        <p class="font-bold">{{ status === null ? 'Checking the speech service…' : status.ok ? 'Speech service is running' : 'Speech service isn\'t answering' }}</p>
        <p class="text-sm text-muted-foreground">
          <template v-if="status?.ok">{{ status.detail?.voicesInstalled?.length ?? 0 }} voice(s) downloaded · Whisper {{ status.detail?.whisperLoaded?.length ? `"${status.detail.whisperLoaded[0]}" loaded` : 'loads on first use' }}</template>
          <template v-else-if="status">Expected at {{ status.url }}. On the server: <code class="rounded bg-muted px-1">systemctl status pico-bot-speech</code></template>
        </p>
      </div>
    </Card>

    <div class="grid gap-6 lg:grid-cols-2">
      <!-- Hearing -->
      <Card class="gap-6 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Ear class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Hearing</h2>
            <p class="text-sm text-muted-foreground">Whisper speech recognition</p>
          </div>
        </div>
        <Field label="Model" hint="Bigger hears better but answers slower. Downloads once, the first time it's used.">
          <div class="grid gap-2 sm:grid-cols-2">
            <button
              v-for="m in whisperModels"
              :key="m.value"
              type="button"
              class="rounded-xl border px-3 py-2 text-left transition-colors"
              :class="voice.sttModel === m.value ? 'border-primary bg-primary/10' : 'hover:border-primary/50'"
              @click="voice.sttModel = m.value as never"
            >
              <p class="text-sm font-bold">{{ m.label }}</p>
              <p class="text-xs text-muted-foreground">{{ m.note }}</p>
            </button>
          </div>
        </Field>
        <div class="grid gap-6 sm:grid-cols-2">
          <Field label="Language you speak">
            <Select v-model="voice.language">
              <option v-for="[code, name] in languages" :key="code" :value="code">{{ name }}</option>
            </Select>
          </Field>
          <Field :label="`Listen for up to ${voice.recordSeconds} s`" hint="Letting go of the talk button stops earlier.">
            <input v-model.number="voice.recordSeconds" type="range" min="2" max="10" class="w-full" />
          </Field>
        </div>
        <div class="flex flex-wrap items-center gap-3 rounded-2xl border bg-background/40 p-4">
          <Button :variant="recording ? 'destructive' : 'default'" class="rounded-full" :disabled="busy === 'listen'" @click="toggleRecord">
            <Square v-if="recording" /><LoaderCircle v-else-if="busy === 'listen'" class="animate-spin" /><Mic v-else />
            {{ recording ? 'Stop' : busy === 'listen' ? 'Listening…' : 'Try it: say something' }}
          </Button>
          <Button variant="outline" class="rounded-full" :disabled="busy === 'whisper'" @click="preloadWhisper">
            <LoaderCircle v-if="busy === 'whisper'" class="animate-spin" /><Download v-else /> Download & load now
          </Button>
          <p v-if="heard !== null" class="w-full rounded-xl bg-muted px-4 py-3 text-sm">“{{ heard }}”</p>
        </div>
      </Card>

      <!-- Speaking -->
      <Card class="gap-6 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Volume2 class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Speaking</h2>
            <p class="text-sm text-muted-foreground">Piper text-to-speech</p>
          </div>
        </div>
        <div class="rounded-2xl border bg-background/40 p-4">
          <p class="text-xs font-bold text-muted-foreground uppercase">Current voice</p>
          <p class="mt-1 text-lg font-extrabold">{{ current?.name ?? voice.ttsVoice }} <span v-if="current" class="text-sm font-semibold text-muted-foreground">· {{ current.languageName }} ({{ current.region }}) · {{ current.quality }}</span></p>
          <div v-if="current && current.speakers > 1" class="mt-3">
            <Field label="Speaker" hint="This voice has several people in it.">
              <Select v-model.number="voice.speaker">
                <option v-for="(name, i) in current.speakerNames.length ? current.speakerNames : Array.from({ length: current.speakers }, (_, i) => `Speaker ${i + 1}`)" :key="i" :value="i">{{ name }}</option>
              </Select>
            </Field>
          </div>
          <Button class="mt-3 rounded-full" size="sm" :disabled="busy === voice.ttsVoice" @click="preview(voice.ttsVoice, voice.speaker)">
            <LoaderCircle v-if="busy === voice.ttsVoice" class="animate-spin" /><Play v-else /> Hear it
          </Button>
        </div>
        <div class="grid gap-6 sm:grid-cols-2">
          <Field :label="`Speed: ${voice.speed < 1 ? 'faster' : voice.speed > 1 ? 'slower' : 'normal'} (${voice.speed.toFixed(2)})`">
            <input v-model.number="voice.speed" type="range" min="0.6" max="1.6" step="0.05" class="w-full" />
          </Field>
          <Field :label="`Robot volume: ${voice.volume}%`">
            <input v-model.number="voice.volume" type="range" min="0" max="100" step="5" class="w-full" />
          </Field>
        </div>
        <Field label="Test sentence"><Input v-model="sample" /></Field>
      </Card>
    </div>

    <!-- Voice browser -->
    <Card class="mt-6 gap-5 px-6">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 class="text-lg font-extrabold">Choose a voice</h2>
          <p class="text-sm text-muted-foreground">Piper has voices in dozens of languages and accents. A voice downloads (20 to 110 MB) the first time you hear it.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <Select v-model="langFilter" class="w-44">
            <option value="">All languages</option>
            <option v-for="[code, name] in languagesAvailable" :key="code" :value="code">{{ name }}</option>
          </Select>
          <div class="relative">
            <Search class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input v-model="filter" placeholder="Name or accent" class="w-48 pl-9" />
          </div>
        </div>
      </div>
      <p v-if="loadingVoices" class="py-6 text-center text-sm text-muted-foreground">Fetching Piper's voice list…</p>
      <p v-else-if="!voices.length" class="py-6 text-center text-sm text-muted-foreground">No voice list: the speech service is offline or can't reach huggingface.co.</p>
      <div v-else class="grid max-h-[32rem] gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
        <div
          v-for="v in shown"
          :key="v.key"
          class="flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors"
          :class="v.key === voice.ttsVoice ? 'border-primary bg-primary/10' : 'bg-background/40'"
        >
          <button type="button" class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground" :aria-label="`Hear ${v.name}`" @click="preview(v.key)">
            <LoaderCircle v-if="busy === v.key" class="size-4 animate-spin" /><Play v-else class="size-4" />
          </button>
          <button type="button" class="min-w-0 flex-1 text-left" @click="choose(v)">
            <p class="truncate text-sm font-bold capitalize">{{ v.name.replace(/_/g, ' ') }}</p>
            <p class="truncate text-xs text-muted-foreground">{{ v.region }} · {{ v.quality }}{{ v.speakers > 1 ? ` · ${v.speakers} speakers` : '' }} · {{ v.sizeMb }} MB</p>
          </button>
          <Badge v-if="v.installed" tone="good">on server</Badge>
        </div>
      </div>
    </Card>
  </div>
</template>
