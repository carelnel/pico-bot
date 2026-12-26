<script setup lang="ts">
import { LoaderCircle, Trash2, Upload } from '@lucide/vue'

/** Songs into the music folder: dropped here, or picked from a list of files. A dropped folder becomes an album. */
const props = defineProps<{ added: string[] }>()
const emit = defineEmits<{ changed: [] }>()
const over = ref(false)
const busy = ref<{ n: number; of: number; name: string } | null>(null)
const picker = useTemplateRef<HTMLInputElement>('picker')
const sound = /\.(mp3|flac|ogg|oga|opus|m4a|aac|wav|wma)$/i

interface Song { file: File; album: string }
const readAll = (dir: FileSystemDirectoryEntry) => new Promise<FileSystemEntry[]>((done) => {
  const reader = dir.createReader()
  const out: FileSystemEntry[] = []
  // (A folder is handed over a hundred files at a time, until an empty lot.)
  const next = () => reader.readEntries((some) => (some.length ? (out.push(...some), next()) : done(out)), () => done(out))
  next()
})
async function songsIn(entry: FileSystemEntry, album = '', depth = 0): Promise<Song[]> {
  if (entry.isFile) return new Promise((done) => (entry as FileSystemFileEntry).file((file) => done([{ file, album }]), () => done([])))
  if (depth > 3) return []
  const inside = await readAll(entry as FileSystemDirectoryEntry)
  return (await Promise.all(inside.map((e) => songsIn(e, entry.name, depth + 1)))).flat()
}
async function drop(e: DragEvent) {
  over.value = false
  if (busy.value) return
  // Asked for at once: the browser forgets what was dropped as soon as this function waits.
  const entries = [...(e.dataTransfer?.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => Boolean(x))
  const plain = [...(e.dataTransfer?.files ?? [])].map((file) => ({ file, album: '' }))
  await send(entries.length ? (await Promise.all(entries.map((x) => songsIn(x)))).flat() : plain)
}
function picked(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])].map((file) => ({ file, album: '' }))
  input.value = ''
  void send(files)
}
async function send(all: Song[]) {
  const songs = all.filter((s) => sound.test(s.file.name))
  if (!songs.length) return void (all.length && useToast().bad('Those aren\'t songs. MP3, FLAC, OGG, M4A, AAC, WAV and WMA work.'))
  let done = 0
  for (const [i, { file, album }] of songs.entries()) {
    busy.value = { n: i + 1, of: songs.length, name: file.name }
    const q = new URLSearchParams({ name: file.name, ...(album ? { album } : {}) })
    // (A song that fails says why by itself; the rest go on.)
    if (await api(`/api/music/files?${q}`, { method: 'PUT', body: file, headers: { 'content-type': 'application/octet-stream' } })) done++
  }
  busy.value = null
  if (done) useToast().good(`${done} song${done === 1 ? '' : 's'} added.`)
  emit('changed')
}
const all = ref(false)
const list = computed(() => (all.value ? props.added : props.added.slice(0, 5)))
async function remove(file: string) {
  if (!(await confirmIt({ title: `Remove ${file.split(/[\\/]/).pop()}?`, text: 'The file is deleted from the server.', yes: 'Remove it', danger: true }))) return
  if (await api('/api/music/files', { method: 'DELETE', body: { file } })) emit('changed')
}
</script>

<template>
  <div>
    <div class="rounded-2xl border-2 border-dashed px-4 py-6 text-center text-sm transition-colors" :class="over && 'border-primary bg-primary/10'" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="drop">
      <p v-if="busy" class="flex items-center justify-center gap-2" role="status"><LoaderCircle class="size-4 shrink-0 animate-spin text-primary" /> <span class="truncate">Song {{ busy.n }} of {{ busy.of }}: {{ busy.name }}</span></p>
      <template v-else>
        <p class="text-muted-foreground"><span class="hidden sm:inline">Drag songs or a folder here, or </span><Button type="button" variant="secondary" size="sm" @click="picker?.click()"><Upload /> Choose songs</Button></p>
        <p class="mt-2 text-xs text-muted-foreground">MP3, FLAC, OGG, M4A, AAC, WAV or WMA. A folder becomes an album: say “play” and its name.</p>
      </template>
      <input ref="picker" type="file" multiple accept="audio/*,.mp3,.flac,.ogg,.oga,.opus,.m4a,.aac,.wav,.wma" class="hidden" aria-label="Choose songs" @change="picked" />
    </div>
    <template v-if="added.length">
      <p class="mt-3 text-xs font-bold text-muted-foreground">Added here</p>
      <ul class="mt-1 divide-y rounded-xl border">
        <li v-for="f in list" :key="f" class="flex items-center gap-2 px-3 py-1 text-sm">
          <span class="min-w-0 flex-1 truncate">{{ f }}</span>
          <Button type="button" variant="ghost" size="sm" :aria-label="`Remove ${f}`" @click="remove(f)"><Trash2 /></Button>
        </li>
      </ul>
      <button v-if="added.length > 5" type="button" class="mt-1.5 text-xs font-semibold text-primary hover:underline" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${added.length}` }}</button>
    </template>
  </div>
</template>
