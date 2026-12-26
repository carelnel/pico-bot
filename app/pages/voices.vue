<script setup lang="ts">
import { effectPresets } from '~~/shared/effects'
import type { Personality } from '~~/shared/personality'
import type { ShortlistVoice } from '~~/shared/settings'
import { Check, CircleAlert, Download, ExternalLink, HardDrive, Heart, LoaderCircle, Mic, Pause, Play, Search, ShieldCheck, Trash2, Users, X } from '@lucide/vue'

interface LibraryVoice {
  key: string
  name: string
  quality?: string
  language?: string
  family?: string
  languageName?: string
  nativeName?: string
  region?: string
  speakers: number
  speakerNames: string[]
  sizeMb: number
  installed: boolean
  licence: string | null
  use: Use | null
}
type Use = 'open' | 'noncommercial' | 'unclear'
interface OtherVoice { key: string; title?: string; sizeMb: number; source: 'community' | 'link' | 'upload' | 'yours'; repo?: string | null; licence?: string | null; use?: Use | null; author?: string | null; host?: string | null; language?: string | null; quality?: string | null; speakers?: number; addedAt?: number | null }
interface Job { id: string; source: string; key: string; label: string; repo: string | null; state: 'waiting' | 'downloading' | 'checking' | 'done' | 'failed' | 'stopped'; bytes: number; total: number; error: string | null }
interface Library { voices: LibraryVoice[]; others: OtherVoice[]; disk: { freeMb: number; voicesMb: number }; online: boolean; cardsReady: boolean; jobs: Job[] }
interface Card { licence: string; licenceUrl: string; use: Use; datasetUrl: string; notes: string; text: string }
interface Repo { repo: string; author: string; name: string; licence: string; use: Use; languages: string[]; downloads: number; likes: number; updated: string; voices: number; samples: number }
interface RepoVoice { file: string; key: string; sizeMb: number; installed: boolean; flagged: boolean; language?: string; quality?: string; speakers?: number; speakerNames?: string[]; problem?: string }
interface RepoDetail extends Repo { revision: string; url: string; voiceList: RepoVoice[]; moreVoices: number; sampleList: { path: string; name: string }[]; description: string; tags: string[]; datasets: string[]; baseModel: string; scanned: boolean; flagged: boolean }

// "Use this voice" is for the robot picked in the menu.
const { settings, save } = useSettings()
const { name } = useCurrentRobot()
const toast = useToast()
const library = ref<Library | null>(null)
const failed = ref('')
const jobs = ref<Job[]>([])

async function load() {
  try {
    library.value = await $fetch<Library>('/api/speech/library')
    jobs.value = library.value.jobs
    failed.value = ''
  } catch (error) {
    failed.value = errorText(error)
  }
}

// --- downloads ---------------------------------------------------------------------------------
const running = (job: Job) => ['waiting', 'downloading', 'checking'].includes(job.state)
const busyJobs = computed(() => jobs.value.filter(running))
const jobFor = (key: string) => jobs.value.find((j) => j.key === key && running(j))
const percent = (job: Job) => (job.total ? Math.min(100, Math.round((job.bytes / job.total) * 100)) : 0)
const jobWords = (job: Job) => (job.state === 'waiting' ? 'Waiting its turn' : job.state === 'checking' ? 'Reading the file through' : `${Math.round(job.bytes / 1e6)} of ${Math.round(job.total / 1e6) || '?'} MB`)
let timer: ReturnType<typeof setTimeout> | undefined
let cardsTimer: ReturnType<typeof setTimeout> | undefined
async function watchJobs() {
  clearTimeout(timer)
  const before = new Map(jobs.value.map((j) => [j.id, j.state]))
  const r = await $fetch<{ jobs: Job[]; disk: Library['disk'] }>('/api/speech/library/jobs').catch(() => null)
  if (r) {
    jobs.value = r.jobs
    if (library.value) library.value.disk = r.disk
    let finished = false
    for (const job of r.jobs) {
      if (before.get(job.id) === job.state || running(job) || !before.has(job.id)) continue
      finished = true
      if (job.state === 'done') toast.good(`“${job.label}” is on the server. Press play to hear it say your sentence.`)
      else if (job.state === 'failed') toast.bad(`“${job.label}” was not downloaded. ${job.error ?? ''}`)
    }
    if (finished) {
      await load()
      if (repo.value) void openRepo(repo.value, true)
    }
  }
  if (busyJobs.value.length) timer = setTimeout(watchJobs, 1000)
}
async function download(body: Record<string, unknown>) {
  const job = await api<Job>('/api/speech/library/download', { method: 'POST', body })
  if (!job) return
  jobs.value = [...jobs.value.filter((j) => j.id !== job.id), job]
  timer = setTimeout(watchJobs, 600)
}
const stop = async (job: Job) => {
  await api(`/api/speech/library/jobs/${job.id}`, { method: 'DELETE' })
  void watchJobs()
}
onMounted(async () => {
  await load()
  if (busyJobs.value.length) void watchJobs()
  // The licences arrive in the background the first time the library is opened.
  const again = async () => {
    if (!library.value || library.value.cardsReady || !library.value.online) return
    await load()
    cardsTimer = setTimeout(again, 4000)
  }
  cardsTimer = setTimeout(again, 4000)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  clearTimeout(cardsTimer)
  sound?.pause()
})

// --- listening ---------------------------------------------------------------------------------
// One thing plays at a time: a recorded sample (nothing is downloaded for it), or a downloaded
// voice saying the test sentence.
const sentence = ref('Hi! I\'m your little desk robot. Shall we get some work done?')
const playing = ref('')
const loading = ref('')
let sound: HTMLAudioElement | null = null
async function play(id: string, source: string | (() => Promise<Blob>)) {
  shortlist.value?.stop()
  sound?.pause()
  if (playing.value === id) {
    playing.value = ''
    return
  }
  playing.value = ''
  loading.value = id
  try {
    const url = typeof source === 'string' ? source : URL.createObjectURL(await source())
    const audio = new Audio(url)
    sound = audio
    audio.volume = (settings.value?.voice.volume ?? 70) / 100
    audio.onended = () => playing.value === id && (playing.value = '')
    await audio.play()
    if (sound === audio) playing.value = id
  } catch (error) {
    if (sound && typeof source === 'string') toast.bad('That sample wouldn\'t play. The voice may not have one.')
    else toast.bad(errorText(error))
  }
  if (loading.value === id) loading.value = ''
}
function quiet() {
  sound?.pause()
  playing.value = ''
}
const sampleUrl = (key: string, speaker = 0) => `/api/speech/library/sample?key=${encodeURIComponent(key)}&speaker=${speaker}`
const playSample = (key: string, speaker = 0) => play(`sample:${key}:${speaker}`, sampleUrl(key, speaker))
const sayIt = (key: string, speaker = 0) =>
  play(`say:${key}:${speaker}`, () => $fetch<Blob>('/api/speech/say', { method: 'POST', body: { text: sentence.value, voice: key, speaker, speed: settings.value?.voice.speed, effects: null }, responseType: 'blob' }))

// --- what is on the server ---------------------------------------------------------------------
const inUse = computed(() => settings.value?.voice.ttsVoice)
// Three shelves, by where a voice came from: Piper's own collection, somebody's page on Hugging
// Face, or the person's own files (uploaded, or fetched from a link on the Voice page).
type Shelf = 'piper' | 'theirs' | 'yours'
interface Kept { key: string; title: string; about: string; sizeMb: number; shelf: Shelf; words: string; voice?: LibraryVoice; other?: OtherVoice }
const shelves: { key: Shelf; label: string; about: string; empty: string }[] = [
  { key: 'piper', label: 'Piper\'s collection', about: 'Downloaded from the collection the Piper project looks after.', empty: 'None of Piper\'s own voices is on the server. Pick one from Piper\'s collection below.' },
  { key: 'theirs', label: 'From Hugging Face', about: 'Published by other people on Hugging Face, downloaded here and checked by the server.', empty: 'No voice from another publisher is on the server. Search "Voices other people made" at the bottom of this page.' },
  { key: 'yours', label: 'Added by you', about: 'Voice files you uploaded, or fetched from a link, on the Voice page.', empty: 'You haven\'t added a voice of your own. That is done on the Voice page, under "Your own voices".' },
]
const kept = computed<Kept[]>(() => {
  if (!library.value) return []
  const official: Kept[] = library.value.voices.filter((v) => v.installed).map((v) => ({ key: v.key, title: pretty(v.name), about: `${v.languageName} (${v.region}) · ${v.quality?.replace('x_low', 'lightest')}`, sizeMb: v.sizeMb, shelf: 'piper', words: `${v.name} ${v.key} ${v.languageName} ${v.region}`, voice: v }))
  const others: Kept[] = library.value.others.map((v) => {
    const theirs = v.source === 'community'
    const detail = [v.language ? languageName(v.language.replace('-', '_').split('_')[0]!.toLowerCase()) : '', (v.speakers ?? 1) > 1 ? `${v.speakers} speakers` : ''].filter(Boolean)
    const from = theirs ? `by ${v.author ?? v.repo}` : v.source === 'link' ? `from a link${v.host ? ` (${v.host})` : ''}` : v.source === 'upload' ? 'uploaded by you' : 'added by you'
    return { key: v.key, title: v.title || v.key, about: [from, ...detail].join(' · '), sizeMb: v.sizeMb, shelf: theirs ? 'theirs' : 'yours', words: `${v.title} ${v.key} ${v.repo ?? ''} ${v.author ?? ''} ${detail.join(' ')}`, other: v }
  })
  return [...official, ...others].sort((a, b) => Number(b.key === inUse.value) - Number(a.key === inUse.value) || a.title.localeCompare(b.title) || a.about.localeCompare(b.about))
})
const shelf = ref<'all' | Shelf>('all')
const findKept = ref('')
const countOn = (key: Shelf) => kept.value.filter((v) => v.shelf === key).length
const shelfTabs = computed(() => [{ value: 'all' as const, label: `All (${kept.value.length})` }, ...shelves.map((s) => ({ value: s.key, label: `${s.label} (${countOn(s.key)})` }))])
const keptShown = computed(() => {
  const words = findKept.value.trim().toLowerCase()
  return shelves
    .filter((s) => shelf.value === 'all' || shelf.value === s.key)
    .map((s) => ({ ...s, voices: kept.value.filter((v) => v.shelf === s.key && (!words || v.words.toLowerCase().includes(words))) }))
    // With everything shown, a shelf with nothing on it is left out; opened by its tab, it says how to fill it.
    .filter((s) => s.voices.length || (shelf.value === s.key && !words))
})
const inUseTitle = computed(() => kept.value.find((v) => v.key === inUse.value)?.title)
const inUseOfficial = computed(() => kept.value.find((v) => v.key === inUse.value)?.shelf === 'piper')
function openKept(v: Kept) {
  if (v.voice) void openVoice(v.voice)
  else if (v.other?.repo) void openRepo({ repo: v.other.repo, author: v.other.author ?? v.other.repo.split('/')[0]!, name: v.other.repo.split('/')[1] ?? v.other.repo, licence: v.other.licence ?? 'Not stated', use: v.other.use ?? 'unclear', languages: [], downloads: 0, likes: 0, updated: '', voices: 1, samples: 0 })
}
const pretty = (name: string) => name.replace(/_/g, ' ')
const size = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`)
async function useVoice(key: string, speaker = 0) {
  if (await save('voice', { ttsVoice: key, speaker, personalityVoice: false }, true)) toast.good(`That is the voice of ${name.value} now, from its next sentence.`)
}
// --- the shortlist -----------------------------------------------------------------------------
const shortlist = ref<{ stop: () => void }>()
// What the robot sounds like now, with what its personality brings.
const personalities = ref<Personality[]>([])
onMounted(async () => (personalities.value = (await $fetch<Personality[]>('/api/personalities').catch(() => null)) ?? []))
const soundNow = computed(() => {
  const v = settings.value!.voice
  const p = personalities.value.find((x) => x.id === settings.value!.ai.personality)
  const brought = v.personalityVoice ? p?.voice : ''
  return { voice: brought || v.ttsVoice, speaker: brought ? 0 : v.speaker, effects: (v.personalityEffects && effectPresets.find((x) => x.key === p?.effects)?.effects) || v.effects, speed: v.speed }
})
const capital = (text: string) => text.replace(/^./, (c) => c.toUpperCase())
const starName = (v: LibraryVoice, i = 0) => `${capital(pretty(v.name))}${v.speakers > 1 && i ? `, ${v.speakerNames[i] ?? `speaker ${i + 1}`}` : ''}`.slice(0, 60)
const nowName = computed(() => capital(kept.value.find((v) => v.key === soundNow.value.voice)?.title ?? ''))
async function useKept(v: ShortlistVoice) {
  const sounds = v.effects ? { effects: v.effects, personalityEffects: false } : {}
  if (await save('voice', { ttsVoice: v.voice, speaker: v.speaker, personalityVoice: false, ...sounds, ...(v.speed ? { speed: v.speed } : {}) }, true)) toast.good(`${name.value} sounds like “${v.name}” now, from the next sentence.`)
}
async function remove(key: string, title: string) {
  if (!(await confirmIt({ title: `Remove “${title}”?`, text: 'It is deleted from the server\'s disk. A robot or character that used it goes back to the usual voice.', yes: 'Remove', danger: true }))) return
  if (await api(`/api/speech/voices/${encodeURIComponent(key)}`, { method: 'DELETE' })) {
    await load()
    if (repo.value) void openRepo(repo.value, true)
  }
}

// --- Piper's collection ------------------------------------------------------------------------
const language = ref('')
const find = ref('')
const quality = ref<'any' | 'light' | 'medium' | 'high'>('any')
const onlyOpen = ref(false)
const languages = computed(() => {
  const m = new Map<string, { name: string; count: number }>()
  for (const v of library.value?.voices ?? []) {
    if (!v.family) continue
    const entry = m.get(v.family) ?? { name: v.languageName ?? v.family, count: 0 }
    entry.count += 1
    m.set(v.family, entry)
  }
  return [...m.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name))
})
// Opens on the language the robot speaks now.
watch([library, inUse], () => {
  if (language.value || !library.value?.voices.length) return
  language.value = library.value.voices.find((v) => v.key === inUse.value)?.family ?? 'en'
}, { immediate: true })
const qualityOf = (q?: string) => (q === 'high' ? 'high' : q === 'medium' ? 'medium' : 'light')
const shown = computed(() => {
  const words = find.value.trim().toLowerCase()
  return (library.value?.voices ?? []).filter(
    (v) =>
      (language.value === 'all' || v.family === language.value)
      && (quality.value === 'any' || qualityOf(v.quality) === quality.value)
      && (!onlyOpen.value || v.use === 'open')
      && (!words || `${v.name} ${v.region} ${v.languageName} ${v.nativeName} ${v.key} ${v.licence ?? ''}`.toLowerCase().includes(words)),
  )
})
const useWords: Record<Use, string> = { open: 'Free to use', noncommercial: 'Not for business use', unclear: 'Licence unclear' }
const useTone = (use: Use | null) => (use === 'open' ? 'good' : use === 'noncommercial' ? 'warn' : 'neutral')
const qualityWords: Record<string, string> = {
  x_low: 'Lightest: a small file that answers fastest, and sounds a little thin (16 kHz).',
  low: 'Light: quick to answer, a little thin (16 kHz).',
  medium: 'Medium: the usual choice. Clear, and quick enough on any server.',
  high: 'High: the fullest sound. Takes about twice as long to make each sentence.',
}

// One voice, opened: its card, every speaker's sample, and the buttons.
const open = ref<LibraryVoice | null>(null)
const card = ref<Card | null>(null)
const speaker = ref(0)
const allSpeakers = ref(false)
const wholeCard = ref(false)
async function openVoice(v: LibraryVoice) {
  open.value = v
  card.value = null
  allSpeakers.value = false
  wholeCard.value = false
  speaker.value = v.key === inUse.value ? Math.min(settings.value?.voice.speaker ?? 0, v.speakers - 1) : 0
  const got = await $fetch<Card>(`/api/speech/library/card?key=${encodeURIComponent(v.key)}`).catch(() => null)
  if (open.value?.key === v.key) card.value = got ?? { licence: 'Couldn\'t be fetched', licenceUrl: '', use: 'unclear', datasetUrl: '', notes: '', text: '' }
}
const live = computed(() => library.value?.voices.find((v) => v.key === open.value?.key) ?? open.value)
const speakerName = (v: LibraryVoice, i: number) => (v.speakerNames[i] ? `Speaker ${i + 1} (${v.speakerNames[i]})` : `Speaker ${i + 1}`)
const speakersShown = computed(() => (open.value ? Array.from({ length: allSpeakers.value ? open.value.speakers : Math.min(open.value.speakers, 12) }, (_, i) => i) : []))

// --- voices other people made ------------------------------------------------------------------
const query = ref('')
const theirLanguage = ref('')
const sort = ref<'downloads' | 'likes' | 'lastModified'>('downloads')
const statedOnly = ref(true)
const results = ref<Repo[] | null>(null)
const searching = ref(false)
async function search() {
  searching.value = true
  const params = new URLSearchParams({ q: query.value.trim(), language: theirLanguage.value, sort: sort.value })
  const r = await api<{ results: Repo[] }>(`/api/speech/library/community?${params}`)
  if (r) results.value = r.results
  searching.value = false
}
const theirs = computed(() => (results.value ?? []).filter((r) => !statedOnly.value || r.licence !== 'Not stated'))
const hidden = computed(() => (results.value?.length ?? 0) - theirs.value.length)
// A long list arrives a screenful at a time.
const showing = ref(18)
watch(results, () => (showing.value = 18))
const languageNames = import.meta.client ? new Intl.DisplayNames(undefined, { type: 'language' }) : null
function languageName(code: string) {
  const known = languages.value.find(([c]) => c === code)?.[1].name
  if (known) return known
  try {
    return languageNames?.of(code) ?? code.toUpperCase()
  } catch {
    return code.toUpperCase()
  }
}
const count = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n))
const month = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}

const repo = ref<Repo | null>(null)
const detail = ref<RepoDetail | null>(null)
const detailFailed = ref('')
async function openRepo(r: Repo, quiet = false) {
  if (!quiet) {
    repo.value = r
    detail.value = null
    detailFailed.value = ''
  }
  try {
    const got = await $fetch<RepoDetail>(`/api/speech/library/community/repo?repo=${encodeURIComponent(r.repo)}`)
    if (repo.value?.repo === r.repo) detail.value = got
  } catch (error) {
    if (!quiet) detailFailed.value = errorText(error)
  }
}
const theirSample = (path: string) => `/api/speech/library/community/sample?${new URLSearchParams({ repo: detail.value!.repo, path, revision: detail.value!.revision })}`
async function downloadTheirs(v: RepoVoice) {
  const d = detail.value
  if (!d) return
  const yes = await confirmIt({
    title: `Download “${v.key}” from ${d.author}?`,
    text: `This voice was published by ${d.author}, somebody neither Piper nor Pico-Bot knows. The server will fetch only the voice's two files (${size(v.sizeMb)}), read the model through, and keep it only if it is a plain Piper voice. The licence shown (${d.licence}) is what ${d.author} chose; nobody has checked it.`,
    yes: 'Download it',
  })
  if (yes) await download({ source: 'community', repo: d.repo, file: v.file, accept: true })
}
</script>

<template>
  <div v-if="library || failed">
    <PageHeader title="Voice library" subtitle="Hundreds of voices in dozens of languages, free on Hugging Face. Listen to a recorded sample first, read what its makers say about it, and download the ones you like onto your server.">
      <RobotSwitcher lead="Choosing for" />
      <Button as-child variant="outline" class="h-12 rounded-2xl"><NuxtLink to="/voice"><Mic /> Voice settings</NuxtLink></Button>
    </PageHeader>

    <Card v-if="failed" class="mb-6 flex-row items-center gap-4 px-6 py-4">
      <CircleAlert class="size-8 shrink-0 text-warn-text" />
      <div class="min-w-0 flex-1">
        <p class="font-bold">The voice library can't be opened right now</p>
        <p class="text-sm text-muted-foreground">{{ failed }}</p>
      </div>
      <Button variant="outline" class="rounded-full" @click="load">Try again</Button>
    </Card>

    <template v-if="library">
      <!-- Downloads in progress -->
      <Card v-if="busyJobs.length" class="mb-6 gap-3 px-6 py-4" aria-live="polite">
        <div v-for="job in busyJobs" :key="job.id" class="flex flex-wrap items-center gap-x-4 gap-y-2">
          <LoaderCircle class="size-5 shrink-0 animate-spin text-primary" />
          <div class="min-w-0 flex-1 basis-56">
            <p class="truncate text-sm font-bold">Downloading “{{ job.label }}”</p>
            <div class="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" :aria-label="`Download of ${job.label}`" :aria-valuenow="percent(job)" aria-valuemin="0" aria-valuemax="100">
              <div class="h-full rounded-full bg-primary transition-[width] duration-500" :style="{ width: `${job.state === 'checking' ? 100 : percent(job)}%` }" />
            </div>
          </div>
          <p class="text-sm text-muted-foreground tabular-nums">{{ jobWords(job) }}</p>
          <Button variant="ghost" size="sm" class="rounded-full" @click="stop(job)"><X /> Stop</Button>
        </div>
      </Card>

      <!-- On this server -->
      <Card class="mb-6 gap-5 px-6">
        <div class="flex flex-wrap items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><HardDrive class="size-5" /></span>
          <div class="min-w-0 flex-1 basis-64">
            <h2 class="text-lg font-extrabold">On this server</h2>
            <p class="text-sm text-muted-foreground">{{ kept.length }} {{ kept.length === 1 ? 'voice' : 'voices' }}, {{ size(library.disk.voicesMb) }} together. {{ size(library.disk.freeMb) }} of the disk is free.{{ inUseTitle ? ` ${name} speaks with` : '' }} <strong v-if="inUseTitle" class="font-bold text-foreground" :class="inUseOfficial && 'capitalize'">{{ inUseTitle }}</strong></p>
          </div>
        </div>
        <Field label="What they say when you press play" hint="A downloaded voice says this sentence. A voice that isn't downloaded yet plays the sample its makers recorded.">
          <Input v-model="sentence" maxlength="300" />
        </Field>
        <EmptyState v-if="!kept.length" title="No voices on the server yet" compact>Pick one from Piper's collection below. The first one takes a minute to arrive.</EmptyState>
        <template v-else>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Segmented v-model="shelf" size="sm" :options="shelfTabs" aria-label="Where the voices came from" />
            <div v-if="kept.length > 6" class="relative ml-auto">
              <Search class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input v-model="findKept" placeholder="Find a voice here" aria-label="Find a voice on the server" class="w-52 pl-9" />
            </div>
          </div>
          <p v-if="!keptShown.length" class="py-4 text-center text-sm text-muted-foreground">No voice on the server matches that.</p>
          <section v-for="s in keptShown" :key="s.key" :aria-label="s.label">
            <div class="mb-2 flex flex-wrap items-baseline gap-x-3">
              <h3 class="text-sm font-extrabold">{{ s.label }} <span class="font-medium text-muted-foreground">· {{ s.voices.length }}</span></h3>
              <p class="text-xs text-muted-foreground">{{ s.about }}</p>
            </div>
            <p v-if="!s.voices.length" class="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">{{ s.empty }}</p>
            <ul v-else class="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
              <li v-for="v in s.voices" :key="v.key" class="flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5" :class="v.key === inUse ? 'border-primary bg-primary/10' : 'bg-background/40'">
                <button type="button" class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground" :aria-label="`Hear ${v.title} say the sentence`" @click="sayIt(v.key, v.key === inUse ? settings?.voice.speaker : 0)">
                  <LoaderCircle v-if="loading.startsWith(`say:${v.key}:`)" class="size-4 animate-spin" /><Pause v-else-if="playing.startsWith(`say:${v.key}:`)" class="size-4" /><Play v-else class="size-4" />
                </button>
                <component :is="v.voice || v.other?.repo ? 'button' : 'div'" :type="v.voice || v.other?.repo ? 'button' : undefined" class="min-w-0 flex-1 text-left" :title="v.other ? v.key : undefined" @click="openKept(v)">
                  <p class="truncate text-sm font-bold" :class="v.voice && 'capitalize'">{{ v.title }}</p>
                  <p class="truncate text-xs text-muted-foreground">{{ v.about }} · {{ size(v.sizeMb) }}</p>
                </component>
                <VoiceStar :voice="v.key" :name="v.voice ? starName(v.voice) : v.title.slice(0, 60)" />
                <Badge v-if="v.key === inUse" tone="brand" :title="`${name}'s voice`"><Check class="size-3" /> in use</Badge>
                <template v-else>
                  <Button variant="outline" size="sm" class="rounded-full" @click="useVoice(v.key)">Use</Button>
                  <Button variant="ghost" size="icon-sm" :aria-label="`Remove ${v.title}`" @click="remove(v.key, v.title)"><Trash2 /></Button>
                </template>
              </li>
            </ul>
          </section>
        </template>
      </Card>

      <VoiceShortlist v-if="settings" ref="shortlist" v-model:sentence="sentence" class="mb-6" :installed="kept.map((v) => v.key)" :downloadable="library.online ? library.voices.map((v) => v.key) : []" :now="soundNow" :now-name="nowName" :robot="name" :volume="settings.voice.volume" @use="useKept" @download="(key) => download({ source: 'official', key })" @playing="quiet" />

      <!-- Piper's collection -->
      <Card class="mb-6 gap-5 px-6">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div class="min-w-0 flex-1 basis-72">
            <h2 class="text-lg font-extrabold">Piper's collection</h2>
            <p class="text-sm text-muted-foreground">The {{ library.voices.length || '' }} voices the Piper project looks after itself. Each comes with a recorded sample, and a card that says whose recordings it was made from and under what licence.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Select v-model="language" class="w-48" aria-label="Language of the voices">
              <option value="all">All languages</option>
              <option v-for="[code, l] in languages" :key="code" :value="code">{{ l.name }} ({{ l.count }})</option>
            </Select>
            <div class="relative">
              <Search class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input v-model="find" placeholder="Name, country, licence" aria-label="Find a voice by name, country or licence" class="w-52 pl-9" />
            </div>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Segmented v-model="quality" size="sm" :options="[{ value: 'any', label: 'Any size' }, { value: 'light', label: 'Light and fast' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }]" />
          <label class="flex items-center gap-2 text-sm"><Switch v-model="onlyOpen" aria-label="Only voices that are free to use for anything" /> Only voices free to use for anything</label>
          <p class="ml-auto text-sm text-muted-foreground" aria-live="polite">{{ shown.length }} {{ shown.length === 1 ? 'voice' : 'voices' }}</p>
        </div>
        <p v-if="!library.online" class="rounded-xl bg-muted px-4 py-3 text-sm">The server can't reach huggingface.co right now, so the collection can't be shown. The voices already on the server work as always.</p>
        <p v-else-if="!shown.length" class="py-6 text-center text-sm text-muted-foreground">No voice matches that. Try another language or fewer words.</p>
        <ul v-else class="grid max-h-[34rem] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
          <li v-for="v in shown" :key="v.key" class="flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors" :class="v.key === inUse ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'">
            <button type="button" class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground" :aria-label="`Hear a sample of ${pretty(v.name)}`" @click="playSample(v.key)">
              <LoaderCircle v-if="loading === `sample:${v.key}:0`" class="size-4 animate-spin" /><Pause v-else-if="playing === `sample:${v.key}:0`" class="size-4" /><Play v-else class="size-4" />
            </button>
            <button type="button" class="min-w-0 flex-1 text-left" :data-voice="v.key" @click="openVoice(v)">
              <p class="truncate text-sm font-bold capitalize">{{ pretty(v.name) }} <span class="font-medium text-muted-foreground normal-case">· {{ v.quality?.replace('x_low', 'lightest') }}</span></p>
              <p class="truncate text-xs text-muted-foreground">{{ language === 'all' ? `${v.languageName}, ` : '' }}{{ v.region }}{{ v.speakers > 1 ? ` · ${v.speakers} speakers` : '' }} · {{ size(v.sizeMb) }}</p>
              <p class="mt-1 flex"><Badge v-if="v.licence" :tone="useTone(v.use)" class="max-w-full"><span class="truncate">{{ v.use === 'unclear' || v.licence.length > 24 ? useWords[v.use ?? 'unclear'] : v.licence }}</span></Badge><span v-else class="skeleton h-5 w-20 rounded-full" /></p>
            </button>
            <VoiceStar :voice="v.key" :name="starName(v)" />
            <span v-if="jobFor(v.key)" class="text-xs font-bold text-primary tabular-nums">{{ percent(jobFor(v.key)!) }}%</span>
            <Badge v-else-if="v.installed" tone="good"><Check class="size-3" /> on server</Badge>
            <Button v-else variant="ghost" size="icon-sm" :aria-label="`Download ${pretty(v.name)} (${size(v.sizeMb)})`" @click="download({ source: 'official', key: v.key })"><Download /></Button>
          </li>
        </ul>
        <p class="text-xs text-muted-foreground">The licence on a voice is the licence of the recordings it learned from, as its card states it. For a robot on your own desk every one of them is fine; it matters if you ever use a voice in something you sell or publish.</p>
      </Card>

      <!-- Voices other people made -->
      <Card class="gap-5 px-6">
        <div class="flex flex-wrap items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Users class="size-5" /></span>
          <div class="min-w-0 flex-1 basis-64">
            <h2 class="text-lg font-extrabold">Voices other people made</h2>
            <p class="text-sm text-muted-foreground">Anybody can train a Piper voice and publish it on Hugging Face: accents and languages Piper has none for, and characters. This searches what is there right now.</p>
          </div>
        </div>
        <div class="flex gap-3 rounded-2xl border bg-background/40 p-4 text-sm">
          <ShieldCheck class="mt-0.5 size-5 shrink-0 text-primary" />
          <div class="space-y-1.5">
            <p><strong>Nobody has checked these.</strong> Not the Piper project, not Pico-Bot. So the server is careful: it fetches only a voice's two files, reads the model through first, and throws it away unless it is a plain Piper voice that needs nothing else from the server.</p>
            <p class="text-muted-foreground">The licence on each is the one its publisher picked. It says nothing about whose voice was copied: a voice made to sound like an actor or a film character is not yours to use in public because its page says "MIT".</p>
          </div>
        </div>
        <form class="flex flex-wrap items-center gap-2" @submit.prevent="search">
          <div class="relative min-w-0 flex-1 basis-56">
            <Search class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input v-model="query" placeholder="A language, an accent, a name" aria-label="Search other people's voices" class="pl-9" maxlength="80" />
          </div>
          <Select v-model="theirLanguage" class="w-44" aria-label="Language">
            <option value="">Any language</option>
            <option v-for="[code, l] in languages" :key="code" :value="code">{{ l.name }}</option>
          </Select>
          <Select v-model="sort" class="w-44" aria-label="Order">
            <option value="downloads">Most downloaded</option>
            <option value="likes">Most liked</option>
            <option value="lastModified">Newest</option>
          </Select>
          <Button type="submit" class="rounded-full" :disabled="searching"><LoaderCircle v-if="searching" class="animate-spin" /><Search v-else /> {{ results === null ? 'Show voices' : 'Search' }}</Button>
        </form>
        <template v-if="results !== null">
          <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
            <label class="flex items-center gap-2 text-sm"><Switch v-model="statedOnly" aria-label="Only voices whose publisher states a licence" /> Only voices whose publisher states a licence</label>
            <p class="ml-auto text-sm text-muted-foreground" aria-live="polite">{{ theirs.length }} found{{ hidden ? `, ${hidden} more without a licence` : '' }}</p>
          </div>
          <p v-if="!theirs.length" class="py-6 text-center text-sm text-muted-foreground">Nothing found for that. Try fewer words, or any language.</p>
          <ul v-else class="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            <li v-for="r in theirs.slice(0, showing)" :key="r.repo" class="min-w-0">
              <button type="button" class="flex h-full w-full flex-col gap-1.5 rounded-xl border bg-background/40 px-4 py-3 text-left transition-colors hover:border-primary/50" @click="openRepo(r)">
                <span class="w-full truncate text-sm font-bold">{{ r.name }}</span>
                <span class="w-full truncate text-xs text-muted-foreground">by {{ r.author }}{{ r.languages.length ? ` · ${r.languages.slice(0, 3).map(languageName).join(', ')}` : '' }}</span>
                <span class="flex flex-wrap gap-1.5">
                  <Badge :tone="r.licence === 'Not stated' ? 'neutral' : useTone(r.use)">{{ r.licence === 'Not stated' ? 'No licence stated' : r.licence }}</Badge>
                  <Badge>{{ r.voices }} {{ r.voices === 1 ? 'voice' : 'voices' }}</Badge>
                  <Badge v-if="r.samples"><Play class="size-3" /> {{ r.samples }}</Badge>
                </span>
                <span class="flex items-center gap-3 text-xs text-muted-foreground"><span class="inline-flex items-center gap-1"><Download class="size-3" /> {{ count(r.downloads) }}</span><span class="inline-flex items-center gap-1"><Heart class="size-3" /> {{ count(r.likes) }}</span><span>{{ month(r.updated) }}</span></span>
              </button>
            </li>
          </ul>
          <div v-if="theirs.length > showing" class="flex justify-center"><Button variant="outline" class="rounded-full" @click="showing += 18">Show {{ Math.min(18, theirs.length - showing) }} more</Button></div>
        </template>
      </Card>
    </template>

    <!-- One of Piper's voices -->
    <Dialog :open="!!open" @update:open="(v: boolean) => !v && (open = null)">
      <DialogContent v-if="open && live" side="right">
        <DialogHeader>
          <DialogTitle class="capitalize">{{ pretty(open.name) }}</DialogTitle>
          <DialogDescription>{{ open.languageName }}{{ open.nativeName && open.nativeName !== open.languageName ? ` (${open.nativeName})` : '' }}, {{ open.region }} · {{ open.speakers > 1 ? `${open.speakers} speakers` : 'one speaker' }} · {{ size(open.sizeMb) }}</DialogDescription>
        </DialogHeader>
        <p class="text-sm">{{ qualityWords[open.quality ?? ''] ?? '' }}</p>

        <div class="rounded-2xl border bg-background/40 p-4">
          <p class="text-xs font-bold text-muted-foreground uppercase">{{ open.speakers > 1 ? 'Listen to each speaker' : 'Listen' }}</p>
          <ul class="mt-2 grid gap-1.5" :class="open.speakers > 1 && 'sm:grid-cols-2'">
            <li v-for="i in speakersShown" :key="i" class="flex items-center gap-2 rounded-xl px-1.5 py-1" :class="open.speakers > 1 && speaker === i && 'bg-primary/10'">
              <button type="button" class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground" :aria-label="`Hear the recorded sample of ${speakerName(open, i)}`" @click="(speaker = i, playSample(open.key, i))">
                <LoaderCircle v-if="loading === `sample:${open.key}:${i}`" class="size-4 animate-spin" /><Pause v-else-if="playing === `sample:${open.key}:${i}`" class="size-4" /><Play v-else class="size-4" />
              </button>
              <button v-if="open.speakers > 1" type="button" class="min-w-0 flex-1 truncate text-left text-sm" :class="speaker === i && 'font-bold'" :aria-pressed="speaker === i" @click="speaker = i">{{ speakerName(open, i) }}</button>
              <span v-else class="flex-1 text-sm">The sample its makers recorded</span>
              <VoiceStar :voice="open.key" :speaker="i" :name="starName(open, i)" />
            </li>
          </ul>
          <Button v-if="open.speakers > speakersShown.length" variant="ghost" size="sm" class="mt-2 rounded-full" @click="allSpeakers = true">Show all {{ open.speakers }} speakers</Button>
          <Button v-if="live.installed" variant="outline" size="sm" class="mt-3 rounded-full" @click="sayIt(open.key, speaker)">
            <LoaderCircle v-if="loading === `say:${open.key}:${speaker}`" class="animate-spin" /><Pause v-else-if="playing === `say:${open.key}:${speaker}`" /><Play v-else /> Hear it say your sentence
          </Button>
        </div>

        <div class="rounded-2xl border bg-background/40 p-4">
          <p class="text-xs font-bold text-muted-foreground uppercase">What its makers say</p>
          <div v-if="!card" class="mt-3 space-y-2"><div class="skeleton h-4 w-2/3 rounded" /><div class="skeleton h-4 w-1/2 rounded" /></div>
          <template v-else>
            <dl class="mt-2 grid gap-2 text-sm">
              <div>
                <dt class="text-xs text-muted-foreground">Licence of the recordings</dt>
                <dd class="flex flex-wrap items-center gap-2"><span>{{ card.licence }}</span><Badge :tone="useTone(card.use)" class="text-foreground">{{ useWords[card.use] }}</Badge></dd>
                <dd v-if="card.licenceUrl"><a :href="card.licenceUrl" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-primary underline underline-offset-2">Read the licence <ExternalLink class="size-3" /></a></dd>
              </div>
              <div v-if="card.datasetUrl">
                <dt class="text-xs text-muted-foreground">The recordings it learned from</dt>
                <dd><a :href="card.datasetUrl" target="_blank" rel="noopener noreferrer" class="inline-flex max-w-full items-center gap-1 text-primary underline underline-offset-2"><span class="truncate">{{ card.datasetUrl.replace(/^https?:\/\//, '') }}</span> <ExternalLink class="size-3 shrink-0" /></a></dd>
              </div>
              <div v-if="card.notes">
                <dt class="text-xs text-muted-foreground">How it was made</dt>
                <dd>{{ card.notes }}</dd>
              </div>
            </dl>
            <template v-if="card.text">
              <Button variant="ghost" size="sm" class="mt-2 -ml-2 rounded-full" :aria-expanded="wholeCard" @click="wholeCard = !wholeCard">{{ wholeCard ? 'Hide the whole card' : 'Read the whole card' }}</Button>
              <PlainCard v-if="wholeCard" :text="card.text" class="mt-2 max-h-80 overflow-y-auto rounded-xl bg-muted px-4 py-3" />
            </template>
          </template>
        </div>

        <div v-if="jobFor(open.key)" class="rounded-2xl border bg-background/40 p-4" aria-live="polite">
          <p class="text-sm font-bold">Downloading… {{ jobWords(jobFor(open.key)!) }}</p>
          <div class="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div class="h-full rounded-full bg-primary transition-[width] duration-500" :style="{ width: `${percent(jobFor(open.key)!)}%` }" /></div>
        </div>
        <DialogFooter class="sm:justify-start">
          <template v-if="live.installed">
            <Button v-if="open.key !== inUse || speaker !== settings?.voice.speaker" class="rounded-full" @click="useVoice(open.key, speaker)"><Check /> Use this voice{{ open.speakers > 1 ? `, speaker ${speaker + 1}` : '' }}</Button>
            <Badge v-else tone="brand" class="px-3 py-1.5 text-sm"><Check class="size-4" /> This is {{ name }}'s voice</Badge>
            <Button v-if="open.key !== inUse" variant="outline" class="rounded-full" @click="remove(open.key, pretty(open.name))"><Trash2 /> Remove</Button>
          </template>
          <Button v-else-if="!jobFor(open.key)" class="rounded-full" @click="download({ source: 'official', key: open.key })"><Download /> Download ({{ size(open.sizeMb) }})</Button>
          <Button v-else variant="outline" class="rounded-full" @click="stop(jobFor(open.key)!)"><X /> Stop the download</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Somebody else's voices -->
    <Dialog :open="!!repo" @update:open="(v: boolean) => !v && (repo = null)">
      <DialogContent v-if="repo" side="right">
        <DialogHeader>
          <DialogTitle class="break-words">{{ repo.name }}</DialogTitle>
          <DialogDescription>Published on Hugging Face by {{ repo.author }}{{ month(repo.updated) ? `, last changed ${month(repo.updated)}` : '' }}. Not checked by Piper or Pico-Bot.</DialogDescription>
        </DialogHeader>
        <p v-if="detailFailed" class="rounded-xl bg-muted px-4 py-3 text-sm">{{ detailFailed }}</p>
        <div v-else-if="!detail" class="space-y-2"><div class="skeleton h-4 w-2/3 rounded" /><div class="skeleton h-4 w-1/2 rounded" /><div class="skeleton h-24 rounded-xl" /></div>
        <template v-else>
          <div class="flex flex-wrap items-center gap-1.5">
            <Badge :tone="detail.licence === 'Not stated' ? 'neutral' : useTone(detail.use)">{{ detail.licence === 'Not stated' ? 'No licence stated' : `${detail.licence} (their choice)` }}</Badge>
            <Badge><Download class="size-3" /> {{ count(detail.downloads) }}</Badge>
            <Badge><Heart class="size-3" /> {{ count(detail.likes) }}</Badge>
            <Badge v-if="detail.flagged" tone="bad">Flagged by Hugging Face's scan</Badge>
            <a :href="detail.url" target="_blank" rel="noopener noreferrer" class="ml-auto inline-flex items-center gap-1 text-sm text-primary underline underline-offset-2">Its page on Hugging Face <ExternalLink class="size-3" /></a>
          </div>

          <div v-if="detail.sampleList.length" class="rounded-2xl border bg-background/40 p-4">
            <p class="text-xs font-bold text-muted-foreground uppercase">Samples they recorded</p>
            <ul class="mt-2 grid gap-1.5 sm:grid-cols-2">
              <li v-for="s in detail.sampleList" :key="s.path" class="flex items-center gap-2">
                <button type="button" class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground" :aria-label="`Hear the sample ${s.name}`" @click="play(`theirs:${s.path}`, theirSample(s.path))">
                  <LoaderCircle v-if="loading === `theirs:${s.path}`" class="size-4 animate-spin" /><Pause v-else-if="playing === `theirs:${s.path}`" class="size-4" /><Play v-else class="size-4" />
                </button>
                <span class="min-w-0 truncate text-sm">{{ s.name }}</span>
              </li>
            </ul>
          </div>

          <div class="rounded-2xl border bg-background/40 p-4">
            <p class="text-xs font-bold text-muted-foreground uppercase">{{ detail.voiceList.length === 1 ? 'The voice' : `${detail.voiceList.length + detail.moreVoices} voices` }}</p>
            <ul class="mt-2 grid gap-2">
              <li v-for="v in detail.voiceList" :key="v.file" class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border px-3 py-2.5">
                <div class="min-w-0 flex-1 basis-48">
                  <p class="truncate text-sm font-bold">{{ v.key }}</p>
                  <p class="truncate text-xs text-muted-foreground">{{ [v.language, v.quality, v.speakers && v.speakers > 1 ? `${v.speakers} speakers` : '', size(v.sizeMb)].filter(Boolean).join(' · ') }}</p>
                  <p v-if="v.problem" class="text-xs text-warn-text">{{ v.problem }}</p>
                  <p v-else-if="v.flagged" class="text-xs text-warn-text">Hugging Face's own scan has flagged this file, so it can't be downloaded here.</p>
                </div>
                <template v-if="v.installed">
                  <Button variant="outline" size="sm" class="rounded-full" @click="sayIt(v.key)"><LoaderCircle v-if="loading === `say:${v.key}:0`" class="animate-spin" /><Pause v-else-if="playing === `say:${v.key}:0`" /><Play v-else /> Hear it</Button>
                  <Badge v-if="v.key === inUse" tone="brand"><Check class="size-3" /> {{ name }}'s voice</Badge>
                  <template v-else>
                    <Button size="sm" class="rounded-full" @click="useVoice(v.key)">Use</Button>
                    <Button variant="ghost" size="icon-sm" :aria-label="`Remove ${v.key}`" @click="remove(v.key, v.key)"><Trash2 /></Button>
                  </template>
                </template>
                <span v-else-if="jobFor(v.key)" class="text-sm font-bold text-primary tabular-nums" aria-live="polite">{{ jobFor(v.key)!.state === 'checking' ? 'Reading it through…' : `${percent(jobFor(v.key)!)}%` }}</span>
                <Button v-else-if="!v.problem && !v.flagged" size="sm" class="rounded-full" @click="downloadTheirs(v)"><Download /> Download</Button>
              </li>
            </ul>
            <p v-if="detail.moreVoices" class="mt-2 text-xs text-muted-foreground">And {{ detail.moreVoices }} more, on its Hugging Face page.</p>
            <p v-if="detail.voiceList.some((v) => v.installed && (v.speakers ?? 1) > 1)" class="mt-2 text-xs text-muted-foreground">A voice with several speakers: choose which one speaks on the Voice page.</p>
          </div>

          <div v-if="detail.description" class="rounded-2xl border bg-background/40 p-4">
            <p class="text-xs font-bold text-muted-foreground uppercase">What {{ detail.author }} wrote about it</p>
            <PlainCard :text="detail.description" class="mt-2" />
          </div>
        </template>
      </DialogContent>
    </Dialog>
  </div>
  <PageLoading v-else />
</template>
