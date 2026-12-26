<script setup lang="ts">
import { CircleCheck, CircleX, Download, LoaderCircle, PlugZap, Sparkles } from '@lucide/vue'
import { releases } from '~~/shared/whatsnew'

// One robot's update: a button when it can fetch the new version itself, a walk-through with a
// download when it is too old for that, and the progress while it is under way. `brief` leaves out
// what is new, for the second and later robots in a row.
const props = defineProps<{ robotId: string; always?: boolean; brief?: boolean }>()
const { updates, refresh } = useUpdates()
usePoll(refresh, 4000)
const r = computed(() => updates.value?.robots.find((x) => x.id === props.robotId) ?? null)
const p = computed(() => r.value?.progress ?? null)
const running = computed(() => Boolean(p.value && ['sent', 'fetching', 'restarting'].includes(p.value.state)))
// A finished update is worth a line for a little while, not forever.
const recent = computed(() => Boolean(p.value?.finishedAt && Date.now() - Date.parse(p.value.finishedAt) < 10 * 60_000))
const percent = computed(() => (!p.value ? 0 : p.value.state === 'restarting' ? 96 : p.value.state === 'sent' ? 3 : Math.round((p.value.step / p.value.total) * 90) + 3))
const stage = computed(() => ({ sent: 'Waiting for the robot to pick it up…', fetching: `Fetching file ${p.value?.step} of ${p.value?.total}…`, restarting: 'All files are in. Restarting with the new version…' })[p.value?.state as 'sent'] ?? '')
const news = computed(() => releases.find((x) => x.version === updates.value?.firmware)?.items.slice(0, 3) ?? [])
const starting = ref(false)
async function start() {
  starting.value = true
  if (await api(`/api/robots/${props.robotId}/update`, { method: 'POST' })) await refresh()
  starting.value = false
}
const open = ref(false)
</script>

<template>
  <div v-if="r && updates">
    <div v-if="running" class="rounded-2xl border border-primary/40 bg-primary/10 px-5 py-4">
      <p class="flex items-center gap-2 font-bold"><LoaderCircle class="size-5 animate-spin text-primary" /> Updating {{ r.name }} to {{ p!.version }}</p>
      <div class="mt-3 h-2 rounded-full bg-muted"><div class="h-2 rounded-full bg-primary transition-all duration-700" :style="{ width: `${percent}%` }" /></div>
      <p class="mt-2 text-sm text-muted-foreground">{{ stage }} Leave it plugged in. Its face shows the progress too.</p>
    </div>
    <div v-else-if="p?.state === 'failed' && recent" class="rounded-2xl border border-destructive/40 bg-destructive/10 px-5 py-4">
      <p class="flex items-center gap-2 font-bold"><CircleX class="size-5 text-destructive" /> The update to {{ p.version }} didn't finish</p>
      <p class="mt-1 text-sm text-muted-foreground">{{ p.error }} The robot kept its old version, so nothing is broken.</p>
      <Button class="mt-3" size="sm" :disabled="!r.online || starting" @click="start"><Download /> Try again</Button>
    </div>
    <div v-else-if="r.state === 'wifi'" class="rounded-2xl border border-primary/40 bg-primary/10 px-5 py-4">
      <div class="flex flex-wrap items-center gap-3">
        <Sparkles class="size-5 text-primary" />
        <div class="min-w-[13rem] flex-1">
          <p class="font-bold">Version {{ updates.firmware }} is ready for {{ r.name }}</p>
          <p class="text-sm text-muted-foreground">It runs {{ r.firmware }}. The update comes over Wi-Fi and takes about a minute; its pins and Wi-Fi settings stay.{{ updates.auto ? ' It will also fetch it by itself tonight.' : '' }}</p>
        </div>
        <Button :disabled="!r.online || starting" @click="start"><LoaderCircle v-if="starting" class="animate-spin" /><Download v-else /> {{ r.online ? 'Update now' : 'Offline' }}</Button>
      </div>
      <ul v-if="news.length && !brief" class="mt-3 list-disc space-y-0.5 pl-9 text-sm text-muted-foreground"><li v-for="i in news" :key="i.what">{{ i.what }}</li></ul>
    </div>
    <div v-else-if="r.state === 'cable'" class="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4">
      <div class="flex flex-wrap items-center gap-3">
        <PlugZap class="size-5 text-amber-500" />
        <div class="min-w-[13rem] flex-1">
          <p class="font-bold">{{ r.name }} needs one last update by cable</p>
          <p class="text-sm text-muted-foreground">It runs {{ r.firmware ?? 'an old version' }}; the newest is {{ updates.firmware }}. Updating over Wi-Fi arrived in 0.8, so a robot from before that can't fetch it by itself yet. After this one time, updates are a button here.</p>
        </div>
        <Button variant="outline" @click="open = !open">{{ open ? 'Hide the steps' : 'Show me how' }}</Button>
      </div>
      <p v-if="open" class="mt-4 text-sm"><b>In Chrome or Edge on a computer:</b> plug the robot in and press <i>Update it over the cable</i> on the <NuxtLink to="/cable" class="font-semibold text-primary">USB cable</NuxtLink> page. That is all. Or with Thonny:</p>
      <ol v-if="open" class="mt-3 list-decimal space-y-2 pl-9 text-sm">
        <li><a href="/api/firmware/program" class="font-semibold text-primary">Download the program files</a> and unzip them. They hold no settings: the robot's <code class="font-mono">config.py</code>, with its pins and Wi-Fi, stays as it is.</li>
        <li>Plug the robot into your computer with its USB cable and open Thonny. Press the red <b>Stop</b> button so the robot's program pauses.</li>
        <li>In Thonny, turn on <b>View → Files</b>. In the top half, open the unzipped folder and select every file in it.</li>
        <li>Right-click the selection and choose <b>Upload to /</b>. Say yes when it asks to overwrite. It takes a minute or two.</li>
        <li>Unplug the robot from the computer and plug it back into its power. When it reports {{ updates.firmware }} here, you are done.</li>
      </ol>
      <p v-if="open" class="mt-3 text-xs text-muted-foreground">Changed the wiring or the board since it was built? Then use <NuxtLink to="/firmware" class="font-semibold text-primary">Build &amp; flash</NuxtLink> instead, which also makes a new <code class="font-mono">config.py</code>.</p>
    </div>
    <div v-else-if="p?.state === 'done' && recent" class="flex items-center gap-2 rounded-2xl border border-good/40 bg-good/10 px-5 py-3 text-sm font-semibold"><CircleCheck class="size-5 text-good" /> {{ r.name }} is now on {{ p.version }}.</div>
    <div v-else-if="always" class="flex flex-wrap items-center gap-3 rounded-2xl border px-5 py-3 text-sm">
      <CircleCheck class="size-5 text-good" />
      <span class="flex-1"><b>Up to date.</b> {{ r.name }} runs {{ r.firmware }}{{ r.state === 'sim' ? ' (a pretend robot)' : '' }}.</span>
      <Button variant="ghost" size="sm" :disabled="!r.online || starting || r.state === 'sim' && false" @click="start">Fetch it again</Button>
    </div>
  </div>
</template>
