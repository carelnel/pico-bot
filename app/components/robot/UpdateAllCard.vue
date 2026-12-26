<script setup lang="ts">
import { Download, LoaderCircle, Sparkles } from '@lucide/vue'

// Several robots behind: one button for the lot. What each of them does is on its own card below.
interface Asked { id: string; name: string; how: 'started' | 'running' | 'waiting' | 'current' | 'cable' | 'failed'; error?: string }
const { updates, refresh } = useUpdates()
const behind = computed(() => (updates.value?.robots ?? []).filter((r) => r.state === 'wifi'))
const running = (r: { progress: { state: string } | null }) => Boolean(r.progress && ['sent', 'fetching', 'restarting'].includes(r.progress.state))
/** The ones the button still has something to do for. */
const todo = computed(() => behind.value.filter((r) => !running(r) && !r.wanted))
const waiting = computed(() => behind.value.filter((r) => r.wanted && !r.online))
const cable = computed(() => (updates.value?.robots ?? []).filter((r) => r.state === 'cable'))
const names = (list: { name: string }[]) => (list.length > 1 ? `${list.slice(0, -1).map((r) => r.name).join(', ')} and ${list.at(-1)!.name}` : list[0]?.name ?? '')
const starting = ref(false)
async function start() {
  starting.value = true
  const r = await api<{ version: string; robots: Asked[] }>('/api/updates/robots', { method: 'POST' })
  starting.value = false
  if (!r) return
  const failed = r.robots.filter((x) => x.how === 'failed')
  const later = r.robots.filter((x) => x.how === 'waiting')
  const going = r.robots.filter((x) => x.how === 'started' || x.how === 'running')
  if (failed.length) useToast().bad(`${names(failed)}: ${failed[0]!.error}`)
  if (going.length || later.length) useToast().good([going.length ? `${names(going)} ${going.length > 1 ? 'are' : 'is'} updating.` : '', later.length ? `${names(later)} will when it is back on.` : ''].filter(Boolean).join(' '))
  await refresh()
}
</script>

<template>
  <div v-if="updates && (behind.length > 1 || waiting.length)" class="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-5 py-4">
    <Sparkles class="size-5 text-primary" />
    <div class="min-w-[13rem] flex-1">
      <p class="font-bold">{{ todo.length ? `Version ${updates.firmware} is ready for ${behind.length} robots` : 'Your robots are updating' }}</p>
      <p class="text-sm text-muted-foreground">
        <template v-if="waiting.length">{{ names(waiting) }} {{ waiting.length > 1 ? 'are' : 'is' }} switched off and will update when back on. </template>
        <template v-if="todo.some((r) => r.online)">They fetch it over Wi-Fi at the same time, in about a minute or two. </template>
        <template v-if="todo.some((r) => !r.online)">One that is switched off does it when it is back on. </template>
        <template v-if="cable.length">{{ names(cable) }} still {{ cable.length > 1 ? 'need' : 'needs' }} a cable once. </template>
      </p>
    </div>
    <Button v-if="todo.length" :disabled="starting" @click="start"><LoaderCircle v-if="starting" class="animate-spin" /><Download v-else /> Update all</Button>
  </div>
</template>
