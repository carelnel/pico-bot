<script setup lang="ts">
import { clone } from '~/lib/utils'
import { CircleCheck, CircleAlert, Download, Ear, LibraryBig, Link2, LoaderCircle, MessageSquareQuote, Mic, Play, Plus, RotateCcw, Square, Trash2, Upload, Volume2, Wand2 } from '@lucide/vue'
import type { Settings, ShortlistVoice } from '~~/shared/settings'
import { defaultEffects, effectKnobs, effectPresets, effectsOff } from '~~/shared/effects'
import type { VoiceEffects } from '~~/shared/effects'
import type { Personality } from '~~/shared/personality'
import type { SpokenWord } from '~~/shared/pronounce'
import { readAs, tidyWords, wordFor, wordReady } from '~~/shared/pronounce'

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
  custom?: boolean
  /** "community": downloaded from somebody's page on Hugging Face through the voice library. */
  source?: string
  /** What to call a voice from the library whose file is only named "model". */
  title?: string
}

const { settings, save } = useSettings({ hold: true })
const voice = ref<Settings['voice'] | null>(null)
watch(settings, (s) => s && !voice.value && (voice.value = clone(s.voice)), { immediate: true })

// A personality can bring a voice and effects of its own.
const personalities = ref<Personality[]>([])
onMounted(async () => (personalities.value = (await api<Personality[]>('/api/personalities')) ?? []))
const character = computed(() => personalities.value.find((p) => p.id === settings.value?.ai.personality))
const broughtVoice = computed(() => (voice.value?.personalityVoice && character.value?.voice) || '')
const broughtEffects = computed(() => (voice.value?.personalityEffects && effectPresets.find((p) => p.key === character.value?.effects)) || null)

const status = ref<{ ok: boolean; url: string; detail?: { whisperLoaded?: string[]; voicesInstalled?: string[] } } | null>(null)
const voices = ref<Voice[]>([])
const loadingVoices = ref(true)
async function loadVoices() {
  const v = await $fetch<{ voices: Voice[] }>('/api/speech/voices').catch(() => null)
  voices.value = v?.voices ?? []
  loadingVoices.value = false
}
onMounted(async () => {
  status.value = await $fetch<typeof status.value>('/api/speech/status').catch(() => null)
  await loadVoices()
})

// The times and the notes come from real recordings on a four-core CPU (docs/speech-measurements.md).
const listenLabel = computed(() => {
  const s = voice.value?.listenSeconds ?? 30
  return s < 60 ? `${s} seconds` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : s === 60 ? '1 minute' : `${s / 60} minutes`
})

const whisperModels = [
  { value: 'tiny', label: 'Tiny', note: '75 MB · a third of a second · misses 1 word in 4' },
  { value: 'base', label: 'Base', note: '145 MB · half a second · good for short questions' },
  { value: 'base.en', label: 'Base, English only', note: '145 MB · as quick as Base · better with accents' },
  { value: 'small', label: 'Small', note: '480 MB · a good second · a third fewer mistakes' },
  { value: 'small.en', label: 'Small, English only', note: '480 MB · a good second · the most accurate of these' },
  { value: 'medium', label: 'Medium', note: '1.5 GB · needs a strong CPU' },
  { value: 'distil-large-v3', label: 'Distil large', note: '1.5 GB · English only, accurate' },
  { value: 'large-v3', label: 'Large', note: '3 GB · best, slow on a CPU' },
]
const languages = [
  ['auto', 'Detect automatically'], ['en', 'English'], ['af', 'Afrikaans'], ['nl', 'Dutch'], ['de', 'German'], ['fr', 'French'], ['es', 'Spanish'],
  ['pt', 'Portuguese'], ['it', 'Italian'], ['zu', 'Zulu (limited)'], ['xh', 'Xhosa (limited)'], ['sw', 'Swahili'], ['pl', 'Polish'], ['sv', 'Swedish'],
  ['ru', 'Russian'], ['uk', 'Ukrainian'], ['tr', 'Turkish'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'],
]

// The voices on the server. Everything else (browsing, samples, downloading) is the Voice library page.
const shown = computed(() => voices.value.filter((v) => v.installed))
const current = computed(() => voices.value.find((v) => v.key === voice.value?.ttsVoice))

const busy = ref<string | null>(null)
const sample = ref('Hi! I\'m your little desk robot. Shall we get some work done?')
let audio: HTMLAudioElement | null = null
async function preview(key: string, speaker?: number, effects: VoiceEffects | null = fx.value, tag = key, text = sample.value) {
  busy.value = tag
  shortlist.value?.stop()
  try {
    const blob = await $fetch<Blob>('/api/speech/say', { method: 'POST', body: { text, voice: key, speaker: speaker ?? 0, speed: voice.value?.speed, effects, words: tidyWords(voice.value?.words ?? []) }, responseType: 'blob' })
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
  // Picked by hand: that wins over the voice its personality brings.
  voice.value.personalityVoice = false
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
  setTimeout(() => recorder?.state === 'recording' && recorder.stop(), 10_000)
}

// --- robot effects ----------------------------------------------------------------------------------
// What it sounds like now: the effects of its personality while those are used, or else its own.
const fx = computed(() => broughtEffects.value?.effects ?? voice.value!.effects)
/** Effects set by hand win over the ones its personality brings. */
function setEffects(effects: VoiceEffects) {
  if (!voice.value) return
  voice.value.effects = effects
  voice.value.personalityEffects = false
}
function usePreset(key: string) {
  const p = effectPresets.find((x) => x.key === key)
  if (!p || !voice.value) return
  setEffects(clone(p.effects))
  hear()
}
function nudge(key: keyof VoiceEffects, value: number) {
  if (!voice.value) return
  setEffects({ ...fx.value, [key]: value, preset: 'custom' })
}
function setChirps(key: 'chirps' | 'chirpStyle', value: string) {
  if (!voice.value) return
  setEffects({ ...fx.value, [key]: value, preset: 'custom' })
}
const knobText = (k: (typeof effectKnobs)[number]) => {
  const v = fx.value[k.key] as number
  if (k.unit === 'semitones') return v === 0 ? 'as recorded' : `${v > 0 ? '+' : ''}${v}`
  if (k.unit) return `${v} ${k.unit}`
  return v ? `${Math.round(v * 100)}%` : 'off'
}
const voiceNow = computed(() => (broughtVoice.value ? { key: broughtVoice.value, speaker: 0 } : { key: voice.value?.ttsVoice ?? '', speaker: voice.value?.speaker ?? 0 }))
const hear = () => preview(voiceNow.value.key, voiceNow.value.speaker, fx.value, 'fx')
const hearPlain = () => preview(voiceNow.value.key, voiceNow.value.speaker, null, 'plain')

// --- the shortlist ----------------------------------------------------------------------------------
const { name: robotName } = useCurrentRobot()
const shortlist = ref<{ stop: () => void }>()
const titleOf = (v?: Voice) => (!v ? '' : v.custom ? (v.title ?? v.key) : v.name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()))
const starName = (v: Voice, speaker = 0) => `${titleOf(v)}${speaker ? `, ${v.speakerNames[speaker] ?? `speaker ${speaker + 1}`}` : ''}`.slice(0, 60)
const soundNow = computed(() => ({ voice: voiceNow.value.key, speaker: voiceNow.value.speaker, effects: fx.value, speed: voice.value!.speed }))
const nowName = computed(() => {
  const v = voices.value.find((x) => x.key === voiceNow.value.key)
  return v ? starName(v, voiceNow.value.speaker) : ''
})
/** Onto the page, to save like any other change here. */
function useKept(v: ShortlistVoice) {
  if (!voice.value) return
  Object.assign(voice.value, { ttsVoice: v.voice, speaker: v.speaker, personalityVoice: false })
  if (v.effects) setEffects(clone(v.effects))
  if (v.speed) voice.value.speed = v.speed
}

// --- names and words --------------------------------------------------------------------------------
const ownerName = computed(() => settings.value?.ai.ownerName.trim() ?? '')
const ownerMissing = computed(() => ownerName.value && !wordFor(voice.value?.words ?? [], ownerName.value))
const wordList = ref<HTMLElement | null>(null)
async function addWord(word = '') {
  voice.value?.words.push({ word, say: '', read: 'voice' })
  await nextTick()
  const inputs = wordList.value?.querySelectorAll<HTMLInputElement>('li:last-child input')
  inputs?.[word ? 1 : 0]?.focus()
}
const hearWord = (w: SpokenWord, i: number) => preview(voiceNow.value.key, voiceNow.value.speaker, fx.value, `word-${i}`, `Hello ${w.word}. Is that how you say ${w.word}?`)
const sayHint = (w: SpokenWord) => (w.read === 'voice' ? 'Write it the way it sounds' : w.read === 'ipa' ? 'e.g. ʃɪˈvɔːn' : 'Leave empty to read the word itself')
const closingBeep = computed(() => ['end', 'both'].includes((broughtEffects.value?.effects ?? voice.value?.effects)?.chirps ?? 'off'))
async function saveVoice() {
  // Rows that were never filled in are dropped.
  voice.value!.words = tidyWords(voice.value!.words)
  return Boolean(await save('voice', voice.value!))
}

// --- your own voices ----------------------------------------------------------------------------------
const mine = computed(() => voices.value.filter((v) => v.custom))
const picker = ref<HTMLInputElement | null>(null)
const uploading = ref('')
async function upload(files: FileList | null) {
  if (!files?.length) return
  const list = [...files].filter((f) => /\.onnx(\.json)?$/i.test(f.name))
  if (!list.length) return useToast().bad('A Piper voice is two files: one ending in .onnx and one ending in .onnx.json.')
  let ready = ''
  // The small settings file first, so a wrong one is caught before the big upload.
  for (const f of list.sort((a, b) => a.size - b.size)) {
    uploading.value = `Uploading ${f.name} (${Math.max(1, Math.round(f.size / 1e6))} MB)…`
    try {
      const r = await $fetch<{ key: string; ready: boolean }>(`/api/speech/voices/custom?name=${encodeURIComponent(f.name)}`, { method: 'PUT', body: f, headers: { 'content-type': 'application/octet-stream' } })
      if (r.ready) ready = r.key
    } catch (error) {
      useToast().bad(errorText(error))
      uploading.value = ''
      return
    }
  }
  uploading.value = ''
  if (picker.value) picker.value.value = ''
  await loadVoices()
  if (ready) useToast().good(`“${ready}” is ready. Press play to hear it.`)
  else useToast().show('Got it. Now add the other file of the pair (.onnx and .onnx.json, same name).')
}
const link = ref('')
async function fetchLink() {
  if (!link.value.trim()) return
  uploading.value = 'Fetching the voice…'
  const r = await api<{ key: string }>('/api/speech/voices/link', { method: 'POST', body: { url: link.value.trim() } })
  uploading.value = ''
  if (!r) return
  link.value = ''
  await loadVoices()
  useToast().good(`“${r.key}” is ready. Press play to hear it.`)
}
async function removeVoice(v: Voice) {
  const r = await api(`/api/speech/voices/${encodeURIComponent(v.key)}`, { method: 'DELETE' })
  if (r) await loadVoices()
}

const changed = computed(() => settings.value && voice.value && JSON.stringify(settings.value.voice) !== JSON.stringify(voice.value))
</script>

<template>
  <div v-if="voice">
    <PageHeader eyebrow="Look &amp; sound" title="Voice" subtitle="How your robot hears (Whisper), how it sounds (Piper) and how robotic that sound is. All of it runs on your own server; nothing is sent to the cloud.">
      <SaveBar :changed="changed" :save="saveVoice" :undo="() => settings && (voice = clone(settings.voice))" />
    </PageHeader>

    <Card class="mb-6 flex-row items-center gap-4 px-6 py-4">
      <component :is="status?.ok ? CircleCheck : CircleAlert" class="size-8 shrink-0" :class="status?.ok ? 'text-good' : 'text-warn-text'" />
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
        <Field label="Model" shared hint="Bigger hears better but answers slower. The English-only ones hear nothing but English, whatever language is chosen below. Downloads once, the first time it's used.">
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
          <Field :label="`Listens for at most ${listenLabel}`" hint="A safety net, for a room that never goes quiet (a television, an audiobook). Normally it stops by itself when you stop talking.">
            <input v-model.number="voice.listenSeconds" type="range" min="10" max="120" step="5" class="w-full" aria-label="The longest it listens" />
          </Field>
          <Field :label="`Waits ${voice.pauseSeconds.toFixed(1)} s of silence before it answers`" hint="Longer if you pause to think and it cuts in; shorter for quicker answers. It applies after the wake word and after the talk button. Every tenth of a second here is a tenth later that it answers.">
            <input v-model.number="voice.pauseSeconds" type="range" min="0.6" max="3" step="0.1" class="w-full" aria-label="Silence that ends a question" />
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
        <div v-if="character?.voice" class="rounded-2xl bg-primary/8 px-4 py-3">
          <Field :label="`Use ${character.name}'s own voice`" :hint="broughtVoice ? `It speaks with ${character.voice}, which comes with its personality. The voice below waits until this is off.` : `${character.name} comes with the voice ${character.voice}. Off: the voice below.`" inline><Switch v-model="voice.personalityVoice" :aria-label="`Use ${character.name}'s own voice`" /></Field>
        </div>
        <div class="rounded-2xl border bg-background/40 p-4" :class="broughtVoice && 'opacity-60'">
          <p class="text-xs font-bold text-muted-foreground uppercase">{{ broughtVoice ? 'Chosen voice (not in use)' : 'Current voice' }}</p>
          <p class="mt-1 text-lg font-extrabold">{{ current?.name ?? voice.ttsVoice }} <span v-if="current" class="text-sm font-semibold text-muted-foreground">· {{ current.custom ? 'your own voice' : `${current.languageName} (${current.region})` }}{{ current.quality ? ` · ${current.quality}` : '' }}</span></p>
          <div v-if="current && current.speakers > 1" class="mt-3">
            <Field label="Speaker" hint="This voice has several people in it.">
              <Select v-model.number="voice.speaker">
                <option v-for="(name, i) in current.speakerNames.length ? current.speakerNames : Array.from({ length: current.speakers }, (_, i) => `Speaker ${i + 1}`)" :key="i" :value="i">{{ name }}</option>
              </Select>
            </Field>
          </div>
          <div class="mt-3 flex items-center gap-2">
            <Button class="rounded-full" size="sm" :disabled="busy === voice.ttsVoice" @click="preview(voice.ttsVoice, voice.speaker)">
              <LoaderCircle v-if="busy === voice.ttsVoice" class="animate-spin" /><Play v-else /> Hear it
            </Button>
            <VoiceStar v-if="current" :voice="current.key" :speaker="voice.speaker" :name="starName(current, voice.speaker)" />
          </div>
        </div>
        <div class="grid gap-6 sm:grid-cols-2">
          <Field :label="`Speed: ${voice.speed < 1 ? 'faster' : voice.speed > 1 ? 'slower' : 'normal'} (${voice.speed.toFixed(2)})`">
            <input v-model.number="voice.speed" type="range" min="0.6" max="1.6" step="0.05" class="w-full" />
          </Field>
          <Field :label="`Robot volume: ${voice.volume}%`" hint="Also in the sound controls, with mute.">
            <input v-model.number="voice.volume" type="range" min="0" max="100" step="5" class="w-full" />
          </Field>
        </div>
        <Field label="Test sentence"><Input v-model="sample" /></Field>
      </Card>
    </div>

    <ListeningTones v-model="voice.tones" class="mt-6" :closing-beep="closingBeep" />

    <!-- Robot effects -->
    <Card class="mt-6 gap-5 px-6">
      <div class="flex flex-wrap items-center gap-3">
        <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Wand2 class="size-5" /></span>
        <div class="min-w-0 flex-1 basis-64">
          <h2 class="text-lg font-extrabold">Make it sound like a robot</h2>
          <p class="text-sm text-muted-foreground">Piper's voices are people. These effects turn one into a small machine that still speaks in whole sentences. Pick a starting point, then tune it.</p>
        </div>
        <Button variant="outline" class="rounded-full" :disabled="busy === 'plain'" @click="hearPlain"><LoaderCircle v-if="busy === 'plain'" class="animate-spin" /><Play v-else /> Without effects</Button>
        <Button class="rounded-full" :disabled="busy === 'fx'" @click="hear"><LoaderCircle v-if="busy === 'fx'" class="animate-spin" /><Play v-else /> Hear it</Button>
      </div>
      <div v-if="character?.effects" class="rounded-2xl bg-primary/8 px-4 py-3">
        <Field :label="`Use the effects that come with ${character.name}`" :hint="broughtEffects ? `Now: ${broughtEffects.label}. Pick a preset or move a slider below and that is used instead.` : 'Off: what is set below.'" inline><Switch v-model="voice.personalityEffects" :aria-label="`Use the effects that come with ${character.name}`" /></Field>
      </div>
      <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <button
          v-for="p in effectPresets"
          :key="p.key"
          type="button"
          class="flex items-start gap-3 rounded-xl border px-3 py-3 text-left transition-colors"
          :class="fx.preset === p.key ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'"
          :aria-pressed="fx.preset === p.key"
          @click="usePreset(p.key)"
        >
          <span class="text-2xl leading-none" aria-hidden="true">{{ p.emoji }}</span>
          <span class="min-w-0">
            <span class="block text-sm font-bold">{{ p.label }}</span>
            <span class="block text-xs text-muted-foreground">{{ p.blurb }}</span>
          </span>
        </button>
      </div>
      <div class="flex items-center gap-2 text-sm">
        <Badge :tone="fx.preset === 'custom' ? 'brand' : 'neutral'">{{ fx.preset === 'custom' ? 'Your own mix' : effectsOff(fx) ? 'No effects' : `Preset: ${effectPresets.find((p) => p.key === fx.preset)?.label ?? fx.preset}` }}</Badge>
        <Button v-if="!effectsOff(fx)" variant="ghost" size="sm" class="rounded-full" @click="setEffects(clone(defaultEffects))"><RotateCcw /> Clear</Button>
      </div>
      <div class="grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
        <template v-for="k in effectKnobs" :key="k.key">
          <Field v-if="!k.with || fx[k.with]" :label="`${k.label}: ${knobText(k)}`" :hint="k.hint">
            <input :value="fx[k.key]" type="range" :min="k.min" :max="k.max" :step="k.step" class="w-full" :aria-label="k.label" @input="nudge(k.key, Number(($event.target as HTMLInputElement).value))" @change="hear" />
          </Field>
        </template>
        <Field label="Chirps and beeps" hint="Little sounds around what it says.">
          <Select :model-value="fx.chirps" aria-label="When it chirps" @update:model-value="(setChirps('chirps', String($event)), hear())">
            <option value="off">None</option>
            <option value="start">Before it talks</option>
            <option value="end">After it talks</option>
            <option value="both">Before and after</option>
          </Select>
        </Field>
        <Field v-if="fx.chirps !== 'off'" label="Kind of chirp" hint="Each sentence gets its own little tune.">
          <Select :model-value="fx.chirpStyle" aria-label="Kind of chirp" @update:model-value="(setChirps('chirpStyle', String($event)), hear())">
            <option value="chirp">Bird-like chirps</option>
            <option value="beep">Plain beeps</option>
            <option value="droid">Droid chatter</option>
          </Select>
        </Field>
      </div>
      <p class="text-xs text-muted-foreground">Effects are added on the server, so they work with every voice and need nothing new on the robot.</p>
    </Card>

    <VoiceShortlist ref="shortlist" v-model:sentence="sample" class="mt-6" :installed="loadingVoices ? null : shown.map((v) => v.key)" :now="soundNow" :now-name="nowName" :robot="robotName" :volume="voice.volume" :words="tidyWords(voice.words)" @use="useKept" @playing="audio?.pause()" />

    <!-- Names and words -->
    <Card class="mt-6 gap-5 px-6">
      <div class="flex flex-wrap items-center gap-3">
        <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><MessageSquareQuote class="size-5" /></span>
        <div class="min-w-0 flex-1 basis-64">
          <h2 class="flex flex-wrap items-center gap-2 text-lg font-extrabold">Names and words <SharedMark /></h2>
          <p class="text-sm text-muted-foreground">Does it say a name wrong? Tell it how the name sounds. Only its speech changes: captions and its memory keep the real spelling.</p>
        </div>
        <Button v-if="ownerMissing" variant="outline" class="rounded-full" @click="addWord(ownerName)"><Plus /> Add “{{ ownerName }}”</Button>
        <Button class="rounded-full" :disabled="voice.words.length >= 100" @click="addWord()"><Plus /> Add a word</Button>
      </div>
      <ul v-if="voice.words.length" ref="wordList" class="grid gap-3">
        <li v-for="(w, i) in voice.words" :key="i" class="grid grid-cols-[minmax(0,1fr)_auto_auto] items-end gap-3 rounded-xl border bg-background/40 p-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto_auto]">
          <Field label="When it's spelled" class="col-span-3 lg:col-span-1"><Input v-model="w.word" maxlength="60" placeholder="e.g. Siobhan" /></Field>
          <Field label="Say it" class="col-span-3 lg:col-span-1">
            <Select v-model="w.read"><option v-for="r in readAs" :key="r.value" :value="r.value">{{ r.label }}</option></Select>
          </Field>
          <Field :label="w.read === 'voice' ? 'Like this' : w.read === 'ipa' ? 'These sounds' : 'Written as (optional)'"><Input v-model="w.say" maxlength="100" :placeholder="sayHint(w)" /></Field>
          <Button class="rounded-full" size="icon" :disabled="!wordReady(w) || busy === `word-${i}`" :aria-label="`Hear ${w.word || 'this word'}`" @click="hearWord(w, i)"><LoaderCircle v-if="busy === `word-${i}`" class="animate-spin" /><Play v-else /></Button>
          <Button variant="ghost" size="icon" :aria-label="`Remove ${w.word || 'this word'}`" @click="voice.words.splice(i, 1)"><Trash2 /></Button>
        </li>
      </ul>
      <p class="text-xs text-muted-foreground">Simple spellings work best: “Shivawn” for Siobhan. Or pick the language a name comes from and it is read that way, as closely as the chosen voice can. The play button uses what is on the page, also before you save.</p>
    </Card>

    <!-- Your own voices -->
    <Card class="mt-6 gap-5 px-6">
      <div class="flex flex-wrap items-center gap-3">
        <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Upload class="size-5" /></span>
        <div class="min-w-0 flex-1 basis-64">
          <h2 class="flex flex-wrap items-center gap-2 text-lg font-extrabold">Your own voices <SharedMark /></h2>
          <p class="text-sm text-muted-foreground">Any Piper voice works: one you trained, or one you were given. A voice is two files with the same name, ending in <code class="rounded bg-muted px-1">.onnx</code> and <code class="rounded bg-muted px-1">.onnx.json</code>.</p>
        </div>
        <input ref="picker" type="file" multiple accept=".onnx,.json" class="hidden" @change="upload(($event.target as HTMLInputElement).files)" />
        <Button class="rounded-full" :disabled="!!uploading" @click="picker?.click()"><LoaderCircle v-if="uploading" class="animate-spin" /><Upload v-else /> Upload both files</Button>
      </div>
      <p v-if="uploading" class="rounded-xl bg-muted px-4 py-3 text-sm" aria-live="polite">{{ uploading }}</p>
      <form class="flex flex-wrap gap-2" @submit.prevent="fetchLink">
        <div class="relative min-w-0 flex-1 basis-72">
          <Link2 class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input v-model="link" placeholder="Or paste a link to a voice's .onnx file" aria-label="Link to a voice's .onnx file" class="pl-9" />
        </div>
        <Button type="submit" variant="outline" :disabled="!link.trim() || !!uploading"><Download /> Fetch it</Button>
      </form>
      <ul v-if="mine.length" class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <li v-for="v in mine" :key="v.key" class="flex items-center gap-3 rounded-xl border px-3 py-2.5" :class="v.key === voice.ttsVoice ? 'border-primary bg-primary/10' : 'bg-background/40'">
          <button type="button" class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground" :aria-label="`Hear ${v.name}`" @click="preview(v.key)">
            <LoaderCircle v-if="busy === v.key" class="size-4 animate-spin" /><Play v-else class="size-4" />
          </button>
          <button type="button" class="min-w-0 flex-1 text-left" @click="choose(v)">
            <p class="truncate text-sm font-bold">{{ v.title ?? v.key }}</p>
            <p class="truncate text-xs text-muted-foreground">{{ v.source === 'community' ? 'from the voice library' : (v.quality ?? 'your voice') }} · {{ v.sizeMb }} MB{{ v.key === voice.ttsVoice ? ' · chosen' : ' · click to use' }}</p>
          </button>
          <Button variant="ghost" size="icon-sm" :aria-label="`Delete ${v.key}`" :disabled="v.key === settings?.voice.ttsVoice" @click="removeVoice(v)"><Trash2 /></Button>
        </li>
      </ul>
      <p class="text-xs text-muted-foreground">Voices of film and game characters that people share online usually come with no licence, which is why none are built in. If you add one, that is your call, and it stays on your own server. The link fetch also takes the <code class="rounded bg-muted px-1">.onnx.json</code> next to it by itself.</p>
    </Card>

    <!-- The voices on the server -->
    <Card class="mt-6 gap-5 px-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="min-w-0 flex-1 basis-64">
          <h2 class="text-lg font-extrabold">Choose a voice</h2>
          <p class="text-sm text-muted-foreground">The voices on your server. Hundreds more, in dozens of languages and accents, are in the voice library: listen to a sample first, then download the ones you like.</p>
        </div>
        <NuxtLink to="/voices"><Button variant="outline" class="rounded-full"><LibraryBig /> Open the voice library</Button></NuxtLink>
      </div>
      <p v-if="loadingVoices" class="py-6 text-center text-sm text-muted-foreground">Looking at the voices on the server…</p>
      <p v-else-if="!shown.length" class="py-6 text-center text-sm text-muted-foreground">No voice is on the server yet. Download one from the voice library.</p>
      <div v-else class="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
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
            <p class="truncate text-sm font-bold" :class="!v.custom && 'capitalize'">{{ v.custom ? (v.title ?? v.key) : v.name.replace(/_/g, ' ') }}</p>
            <p class="truncate text-xs text-muted-foreground">{{ [v.custom ? '' : `${v.languageName}, ${v.region}`, v.quality, v.speakers > 1 ? `${v.speakers} speakers` : '', v.sizeMb ? `${v.sizeMb} MB` : ''].filter(Boolean).join(' · ') }}</p>
          </button>
          <VoiceStar :voice="v.key" :name="starName(v)" />
          <Badge v-if="v.key === voice.ttsVoice" tone="brand">chosen</Badge>
          <Badge v-else-if="v.custom" tone="neutral">{{ v.source === 'community' ? 'from the library' : 'yours' }}</Badge>
        </div>
      </div>
    </Card>
  </div>
  <PageLoading v-else />
</template>
