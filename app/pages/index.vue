<script setup lang="ts">
import { Activity, Clock, Cpu, Plus, Wifi } from '@lucide/vue'
import type { RobotSummary } from '~~/shared/protocol'
import { ago } from '~/lib/time'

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
            :eye-color="face?.eyeColor"
            :bg-color="face?.backgroundColor"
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
              <p class="text-xs text-muted-foreground">{{ r.board ?? 'Unknown board' }} · v{{ r.firmware ?? '?' }}</p>
            </div>
            <StatusPill :online="r.online" />
          </div>
          <div class="flex justify-center">
            <RobotPreview
              :size="150"
              :expression="r.state.expression && r.state.expression !== 'neural' && r.state.expression !== 'text' ? r.state.expression : face?.idleExpression"
              :thinking="r.state.mode === 'thinking'"
              :chest="r.state.chest ?? 'heartbeat'"
              :eye-color="(r.overrides.eyeColor as string) ?? face?.eyeColor"
              :bg-color="face?.backgroundColor"
              :mono="mono"
              :offline="!r.online"
            />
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
