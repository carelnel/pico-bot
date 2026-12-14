<script setup lang="ts">
import { boardName } from '~~/shared/boards'
import { Activity, Clock, Cpu, Hand, Heart, Plus, Smile, Wifi } from '@lucide/vue'
import type { Command, RobotSummary } from '~~/shared/protocol'
import { ago } from '~/lib/time'
import { faceLook } from '~~/shared/settings'
import { clockPalette } from '~~/shared/clock'

const { settings } = useSettings()
const robots = ref<RobotSummary[] | null>(null)
usePoll(async () => {
  const r = await $fetch<RobotSummary[]>('/api/robots').catch(() => null)
  if (r) robots.value = r
}, 3000)

const online = computed(() => robots.value?.filter((r) => r.online).length ?? 0)
const hour = new Date().getHours()
const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
const face = computed(() => settings.value?.face)
const mono = computed(() => settings.value?.chest.driver === 'max7219')
/** A resting robot shows its clock face; so does its card. */
function clockFor(r: RobotSummary) {
  const c = settings.value?.clock
  if (!c) return null
  const key = (r.overrides.clockFace as string) || c.face
  return { face: key, colors: clockPalette(key, c.matchFace, faceLook(face.value, r.overrides)), options: c, timeZone: c.timeZone }
}

// The robot in the hero waves hello when the page opens.
const heroGesture = ref<string | null>(null)
onMounted(() => setTimeout(() => (heroGesture.value = 'wave'), 600))

// Quick things to send from a robot's card, without opening it.
const quick: { label: string; icon: unknown; command: Command; look: { expression?: string; gesture?: string; chest?: string } }[] = [
  { label: 'Smile', icon: Smile, command: { type: 'expression', name: 'happy', seconds: 6 }, look: { expression: 'happy' } },
  { label: 'Wave', icon: Hand, command: { type: 'gesture', name: 'wave' }, look: { gesture: 'wave' } },
  { label: 'Love', icon: Heart, command: { type: 'expression', name: 'love', seconds: 6 }, look: { expression: 'love', chest: 'love' } },
]
const flash = reactive(new Map<string, { expression?: string; gesture?: string; chest?: string }>())
async function send(r: RobotSummary, q: (typeof quick)[number]) {
  flash.set(r.id, { ...q.look })
  setTimeout(() => flash.delete(r.id), 4000)
  if (q.look.chest) api(`/api/robots/${r.id}/commands`, { method: 'POST', body: { type: 'chest', name: q.look.chest, seconds: 6 } })
  if (await api(`/api/robots/${r.id}/commands`, { method: 'POST', body: q.command })) useToast().good(r.online ? `${q.label}: sent to ${r.name}.` : `${r.name} is offline; it will ${q.label.toLowerCase()} when it's back.`)
}
const modeLabel: Record<string, string> = { idle: 'Idle', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', sleeping: 'Asleep', clock: 'Resting' }
const version = (v: string | null) => (v && /^\d/.test(v) ? `v${v}` : v ?? '?')
</script>

<template>
  <div>
    <!-- Hero -->
    <section class="hero-gradient relative mb-10 overflow-hidden rounded-[2rem] border p-6 sm:p-10">
      <div class="grid items-center gap-8 md:grid-cols-[1fr_auto]">
        <div>
          <p class="mb-2 text-sm font-bold text-primary">{{ greeting }}{{ settings?.ai.ownerName ? `, ${settings.ai.ownerName}` : '' }} 👋</p>
          <h1 class="text-4xl font-extrabold tracking-tight sm:text-5xl">
            Your <span class="text-gradient">pico-bots</span>
          </h1>
          <p class="mt-3 max-w-lg text-muted-foreground">
            <template v-if="robots?.length">{{ robots.length }} robot{{ robots.length === 1 ? '' : 's' }}, {{ online }} online right now. Tap one to make it smile, talk or wave.</template>
            <template v-else>Little desk companions with a face, a heart and a voice. Build one, flash it, and it will appear here.</template>
          </p>
          <div class="mt-6 flex flex-wrap gap-3">
            <Button as-child size="lg" class="rounded-xl"><NuxtLink to="/robots/add"><Plus /> Add a robot</NuxtLink></Button>
            <Button as-child size="lg" variant="outline" class="rounded-xl"><NuxtLink to="/firmware"><Cpu /> Build & flash</NuxtLink></Button>
          </div>
        </div>
        <div class="mx-auto">
          <RobotPreview
            :size="220"
            :expression="robots?.length ? face?.idleExpression : 'happy'"
            :chest="settings?.chest.idleAnimation ?? 'heartbeat'"
            :look="faceLook(face)"
            :shell="face?.shell"
            :gesture="heroGesture"
            :mono="mono"
          />
        </div>
      </div>
    </section>

    <!-- Robots -->
    <div v-if="robots === null" class="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      <div v-for="i in 3" :key="i" class="h-72 animate-pulse rounded-2xl bg-muted/60" />
    </div>
    <div v-else-if="robots.length" class="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      <NuxtLink v-for="r in robots" :key="r.id" :to="`/robots/${r.id}`" class="group">
        <Card class="h-full gap-4 py-5 transition-all group-hover:-translate-y-1 group-hover:shadow-xl group-hover:shadow-primary/10">
          <div class="flex items-start justify-between px-5">
            <div>
              <h3 class="text-lg font-extrabold">{{ r.name }}</h3>
              <p class="text-xs text-muted-foreground">{{ boardName(r.board) ?? 'Unknown board' }} · {{ version(r.firmware) }}<template v-if="r.online"> · {{ modeLabel[r.state.mode ?? 'idle'] ?? r.state.mode }}</template></p>
            </div>
            <StatusPill :online="r.online" />
          </div>
          <div class="flex justify-center">
            <RobotPreview
              :size="150"
              :expression="flash.get(r.id)?.expression ?? (r.state.expression && r.state.expression !== 'neural' && r.state.expression !== 'text' ? r.state.expression : face?.idleExpression)"
              :thinking="!flash.has(r.id) && r.state.mode === 'thinking'"
              :chest="flash.get(r.id)?.chest ?? r.state.chest ?? 'heartbeat'"
              :gesture="flash.get(r.id)?.gesture"
              :look="faceLook(face, r.overrides)"
              :shell="(r.overrides.shell as string) ?? face?.shell"
              :mono="mono"
              :offline="!r.online"
              :clock="!flash.has(r.id) && r.online && r.state.expression === 'clock' ? clockFor(r) : null"
            />
          </div>
          <div class="flex justify-center gap-1.5 px-5">
            <button
              v-for="q in quick"
              :key="q.label"
              type="button"
              class="inline-flex items-center gap-1 rounded-full border bg-background/60 px-3 py-1 text-xs font-bold transition-colors hover:border-primary/60 hover:text-primary"
              @click.prevent.stop="send(r, q)"
            >
              <component :is="q.icon" class="size-3.5" /> {{ q.label }}
            </button>
          </div>
          <div class="grid grid-cols-3 gap-2 px-5 text-center text-xs">
            <div class="rounded-xl bg-muted/60 p-2">
              <Activity class="mx-auto mb-1 size-4 text-primary" />
              <p class="font-bold">{{ ago(r.lastActive) }}</p>
              <p class="text-muted-foreground">last active</p>
            </div>
            <div class="rounded-xl bg-muted/60 p-2">
              <Clock class="mx-auto mb-1 size-4 text-primary" />
              <p class="font-bold">{{ r.online ? 'now' : ago(r.lastSeen) }}</p>
              <p class="text-muted-foreground">last online</p>
            </div>
            <div class="rounded-xl bg-muted/60 p-2">
              <Wifi class="mx-auto mb-1 size-4 text-primary" />
              <p class="font-bold">{{ r.state.rssi ? `${r.state.rssi} dBm` : '–' }}</p>
              <p class="text-muted-foreground">signal</p>
            </div>
          </div>
        </Card>
      </NuxtLink>
    </div>
    <Card v-else class="items-center px-6 py-12 text-center">
      <p class="text-5xl">🤖</p>
      <h2 class="text-xl font-extrabold">No robots yet</h2>
      <p class="max-w-md text-muted-foreground">
        Start on <NuxtLink to="/firmware" class="font-semibold text-primary">Build & flash</NuxtLink> to get the code onto your board. When it switches on, it shows a 4-digit code on its face: type that in under
        <NuxtLink to="/robots/add" class="font-semibold text-primary">Add a robot</NuxtLink>.
      </p>
      <p class="text-xs text-muted-foreground">No hardware yet? <code class="rounded bg-muted px-1.5 py-0.5">pnpm sim</code> runs a pretend robot that pairs and responds just like a real one.</p>
    </Card>
  </div>
</template>
