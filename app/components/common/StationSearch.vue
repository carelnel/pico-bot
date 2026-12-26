<script setup lang="ts">
import { Ear, LoaderCircle, Plus, Search, Square } from '@lucide/vue'
import type { FoundStation } from '~~/shared/stations'

/** Find a radio station by its name, hear it in the browser, and add it. */
const props = defineProps<{ have: string[]; full?: boolean }>()
const emit = defineEmits<{ add: [station: { name: string; url: string }] }>()
const query = ref('')
const found = ref<FoundStation[] | null>(null)
const busy = ref(false)
async function search() {
  if (query.value.trim().length < 2) return
  busy.value = true
  hush()
  found.value = (await api<FoundStation[]>(`/api/music/stations?q=${encodeURIComponent(query.value.trim())}`)) ?? null
  busy.value = false
}
let audio: HTMLAudioElement | null = null
const hearing = ref('')
function hush() {
  audio?.pause()
  // (Pausing alone keeps the stream coming in.)
  audio?.removeAttribute('src')
  audio = null
  hearing.value = ''
}
async function hear(s: FoundStation) {
  const again = hearing.value === s.url
  hush()
  if (again) return
  hearing.value = s.url
  const mine = (audio = new Audio(s.url))
  mine.volume = 0.6
  try {
    await mine.play()
  } catch {
    if (audio !== mine) return
    hush()
    useToast().show('This browser can\'t play that one. The robot may still be able to.')
  }
}
onBeforeUnmount(hush)
</script>

<template>
  <div>
    <form class="flex gap-2" @submit.prevent="search">
      <Input v-model="query" type="search" maxlength="80" placeholder="Search for a station by name" aria-label="Search for a radio station" class="flex-1" />
      <Button type="submit" variant="secondary" :disabled="busy || query.trim().length < 2"><LoaderCircle v-if="busy" class="animate-spin" /><Search v-else /> Find</Button>
    </form>
    <p v-if="found && !found.length" class="mt-2 text-sm text-muted-foreground" role="status">No station by that name. Try a shorter part of it.</p>
    <ul v-else-if="found" class="mt-2 divide-y rounded-xl border" aria-label="Stations found">
      <li v-for="s in found" :key="s.url" class="flex items-center gap-2 px-3 py-2 text-sm">
        <div class="min-w-0 flex-1">
          <p class="truncate font-semibold">{{ s.name }}</p>
          <p class="truncate text-xs text-muted-foreground">{{ [s.country, ...s.tags].filter(Boolean).join(', ') || 'No details' }}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" :aria-label="hearing === s.url ? `Stop ${s.name}` : `Listen to ${s.name} here`" @click="hear(s)"><Square v-if="hearing === s.url" /><Ear v-else /></Button>
        <Button type="button" variant="outline" size="sm" :disabled="full || props.have.includes(s.url)" :aria-label="`Add ${s.name}`" @click="emit('add', { name: s.name, url: s.url })"><Plus /> {{ props.have.includes(s.url) ? 'Added' : 'Add' }}</Button>
      </li>
    </ul>
    <p v-if="found?.length" class="mt-1.5 text-xs text-muted-foreground">From <a href="https://www.radio-browser.info" target="_blank" rel="noopener" class="font-semibold text-primary">radio-browser.info</a>, a free directory. The ear plays a station here in your browser.</p>
  </div>
</template>
