<script setup lang="ts">
import { Check, Download, ListMusic, LoaderCircle, Pause, Pencil, Play, Plus, Square, Star, X } from '@lucide/vue'
import { effectPresets, effectsOff } from '~~/shared/effects'
import type { VoiceEffects } from '~~/shared/effects'
import type { SpokenWord } from '~~/shared/pronounce'
import type { ShortlistVoice } from '~~/shared/settings'

/** The voices you starred, one after another with the same sentence, and the ones you kept with their effects. */
interface Sound { voice: string; speaker: number; effects: VoiceEffects; speed: number }
const props = defineProps<{
  /** Which voices are on the server; null while that isn't known. */
  installed: string[] | null
  /** The ones the page can download, for a star on a voice that isn't there yet. */
  downloadable?: string[]
  /** How the robot sounds with what is on the page now. */
  now: Sound
  /** What to suggest as a name for that. */
  nowName?: string
  robot: string
  volume: number
  words?: SpokenWord[]
}>()
const emit = defineEmits<{ use: [entry: ShortlistVoice]; download: [voice: string]; playing: [] }>()
const sentence = defineModel<string>('sentence', { required: true })
const { list, add, remove, rename } = useVoiceShortlist()

const here = (v: ShortlistVoice) => !props.installed || props.installed.includes(v.voice)
const ready = computed(() => list.value.filter(here))
const about = (v: ShortlistVoice) => {
  const effects = !v.effects ? '' : v.effects.preset === 'custom' ? 'your own mix of effects' : effectsOff(v.effects) ? 'without effects' : `effects: ${effectPresets.find((p) => p.key === v.effects!.preset)?.label ?? v.effects.preset}`
  return [effects, v.voice, v.speaker ? `speaker ${v.speaker + 1}` : ''].filter(Boolean).join(' · ')
}
const same = (a: VoiceEffects, b: VoiceEffects) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())
const inUse = (v: ShortlistVoice) => v.voice === props.now.voice && v.speaker === props.now.speaker && (!v.effects || (same(v.effects, props.now.effects) && (v.speed ?? props.now.speed) === props.now.speed))

// --- listening: one, or all of them in a row -----------------------------------------------------
const dress = ref<'kept' | 'now'>('kept')
const playing = ref('')
const loading = ref('')
const row = ref(false)
let audio: HTMLAudioElement | null = null
/** Counts up with every start and stop, so that a sentence which arrives late is not played. */
let turn = 0
let finish: (() => void) | null = null
const make = (v: ShortlistVoice) => {
  const now = dress.value === 'now'
  return $fetch<Blob>('/api/speech/say', { method: 'POST', body: { text: sentence.value.trim() || 'Hello!', voice: v.voice, speaker: v.speaker, speed: (now ? null : v.speed) ?? props.now.speed, effects: now ? props.now.effects : v.effects, words: props.words }, responseType: 'blob' })
}
function stop() {
  turn += 1
  audio?.pause()
  playing.value = loading.value = ''
  row.value = false
  finish?.()
}
async function run(voices: ShortlistVoice[]) {
  stop()
  emit('playing')
  const mine = turn
  row.value = voices.length > 1
  // The next one is made while this one talks, so they follow each other closely.
  let next: Promise<Blob> | null = null
  for (const [i, v] of voices.entries()) {
    loading.value = v.id
    try {
      const blob = await (next ?? make(v))
      if (mine !== turn) return
      const after = voices[i + 1]
      next = after ? make(after) : null
      next?.catch(() => {})
      const url = URL.createObjectURL(blob)
      const sound = (audio = new Audio(url))
      sound.volume = props.volume / 100
      loading.value = ''
      playing.value = v.id
      await sound.play()
      await new Promise<void>((done) => {
        finish = done
        sound.onended = sound.onerror = () => done()
      })
      URL.revokeObjectURL(url)
    } catch (error) {
      if (mine === turn) useToast().bad(`${v.name}: ${errorText(error)}`)
      next = null
    }
    if (mine !== turn) return
    await new Promise((r) => setTimeout(r, 350))
    if (mine !== turn) return
  }
  stop()
}
const toggle = (v: ShortlistVoice) => (playing.value === v.id ? stop() : run([v]))
onBeforeUnmount(stop)
defineExpose({ stop })

// --- names ---------------------------------------------------------------------------------------
const naming = ref(false)
const title = ref('')
const nameBox = ref<HTMLElement>()
async function startNaming() {
  const preset = effectsOff(props.now.effects) ? '' : effectPresets.find((p) => p.key === props.now.effects.preset)?.label ?? 'my mix'
  title.value = [props.nowName || props.now.voice, preset].filter(Boolean).join(', ').slice(0, 60)
  naming.value = true
  await nextTick()
  nameBox.value?.querySelector('input')?.select()
}
async function keepNow() {
  if (!title.value.trim()) return
  if (await add({ name: title.value, voice: props.now.voice, speaker: props.now.speaker, effects: { ...props.now.effects }, speed: props.now.speed })) naming.value = false
}
const renaming = ref('')
async function startRename(v: ShortlistVoice) {
  renaming.value = v.id
  title.value = v.name
  await nextTick()
  document.getElementById(`short-${v.id}`)?.focus()
}
async function keepName(v: ShortlistVoice) {
  if (renaming.value !== v.id) return
  renaming.value = ''
  if (title.value.trim() && title.value.trim() !== v.name) await rename(v.id, title.value)
}
</script>

<template>
  <Card id="shortlist" class="scroll-mt-6 gap-5 px-6">
    <div class="flex flex-wrap items-center gap-3">
      <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Star class="size-5" /></span>
      <div class="min-w-0 flex-1 basis-64">
        <h2 class="flex flex-wrap items-center gap-2 text-lg font-extrabold">Shortlist <SharedMark /></h2>
        <p class="text-sm text-muted-foreground">Star the voices you like and hear them say the same sentence one after another. A voice kept with its effects is one tap to go back to.</p>
      </div>
      <Button v-if="!naming" variant="outline" class="rounded-full" @click="startNaming"><Plus /> Keep how it sounds now</Button>
      <Button v-if="ready.length > 1" class="rounded-full" @click="row ? stop() : run(ready)"><Square v-if="row" /><ListMusic v-else /> {{ row ? 'Stop' : `Play all ${ready.length}` }}</Button>
    </div>
    <form v-if="naming" ref="nameBox" class="flex flex-wrap items-end gap-2 rounded-2xl bg-primary/8 px-4 py-3" @submit.prevent="keepNow">
      <Field label="Name for this voice with its effects and speed" class="min-w-0 flex-1 basis-56" for="short-new"><Input id="short-new" v-model="title" maxlength="60" /></Field>
      <Button type="submit" :disabled="!title.trim()"><Check /> Keep it</Button>
      <Button type="button" variant="ghost" @click="naming = false">Cancel</Button>
    </form>
    <p v-if="!list.length" class="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">Nothing here yet. Press the star next to a voice to put it on the list.</p>
    <template v-else>
      <div class="flex flex-wrap items-end gap-x-5 gap-y-3">
        <Field label="They all say" class="min-w-0 flex-1 basis-64" for="short-say"><Input id="short-say" v-model="sentence" maxlength="300" /></Field>
        <Segmented v-model="dress" size="sm" :options="[{ value: 'kept', label: 'As kept' }, { value: 'now', label: `With ${robot}'s effects` }]" aria-label="How to play them" />
      </div>
      <ul class="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <li v-for="v in list" :key="v.id" class="flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2.5 transition-colors" :class="playing === v.id ? 'border-primary bg-primary/15' : 'bg-background/40'">
          <button v-if="here(v)" type="button" class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground" :aria-label="playing === v.id ? `Stop ${v.name}` : `Hear ${v.name}`" @click="toggle(v)">
            <LoaderCircle v-if="loading === v.id" class="size-4 animate-spin" /><Pause v-else-if="playing === v.id" class="size-4" /><Play v-else class="size-4" />
          </button>
          <Input v-if="renaming === v.id" :id="`short-${v.id}`" v-model="title" maxlength="60" class="min-w-0 flex-1" :aria-label="`New name for ${v.name}`" @blur="keepName(v)" @keydown.enter="keepName(v)" @keydown.esc="renaming = ''" />
          <div v-else class="min-w-0 flex-1">
            <p class="flex items-center gap-1 text-sm font-bold"><span class="truncate" :title="v.name">{{ v.name }}</span><Button variant="ghost" size="icon-sm" class="size-6 shrink-0 text-muted-foreground" :aria-label="`Rename ${v.name}`" @click="startRename(v)"><Pencil class="size-3" /></Button></p>
            <p class="truncate text-xs text-muted-foreground" :title="about(v)">{{ here(v) ? about(v) : 'Not on the server' }}</p>
          </div>
          <template v-if="renaming !== v.id">
            <Badge v-if="here(v) && inUse(v)" tone="brand"><Check class="size-3" /> in use</Badge>
            <Button v-else-if="here(v)" variant="outline" size="sm" class="rounded-full" :aria-label="`Use ${v.name}`" @click="emit('use', v)">Use</Button>
            <Button v-else-if="downloadable?.includes(v.voice)" variant="outline" size="sm" class="rounded-full" :aria-label="`Get it: ${v.name}`" @click="emit('download', v.voice)"><Download /> Get it</Button>
            <Button variant="ghost" size="icon-sm" :aria-label="`Take ${v.name} off the shortlist`" @click="remove(v.id)"><X /></Button>
          </template>
        </li>
      </ul>
    </template>
  </Card>
</template>
