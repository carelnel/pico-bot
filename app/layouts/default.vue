<script setup lang="ts">
import { BookHeart, ChartColumn, Stethoscope, AudioLines, Gamepad2, BellOff, BellRing, Bot, CalendarCheck, CloudSun, Cpu, Eye, House, Info, MessageSquareQuote, Mic, Monitor, Moon, Palette, PartyPopper, Plus, SlidersHorizontal, Smile, Sparkles, Sun, Volume1, Volume2, VolumeX, Music } from '@lucide/vue'
import { accents, useTheme } from '~/composables/useTheme'
import { soundModes } from '~~/shared/settings'

const { mode, accent } = useTheme()
const { toasts } = useToast()
const route = useRoute()

// The pages, grouped by what you came to do.
const groups = [
  {
    label: 'Everyday',
    items: [
      { to: '/', label: 'My robots', icon: House },
      { to: '/today', label: 'Today', icon: CalendarCheck },
      { to: '/sound', label: 'Sound & alerts', icon: BellRing },
      { to: '/remote', label: 'Remote', icon: Gamepad2 },
      { to: '/stats', label: 'Stats', icon: ChartColumn },
    ],
  },
  {
    label: 'Character',
    items: [
      { to: '/personality', label: 'Personality', icon: Smile },
      { to: '/quirks', label: 'Quirks & habits', icon: PartyPopper },
      { to: '/ai', label: 'Brain (AI)', icon: Sparkles },
      { to: '/memory', label: 'Memory', icon: BookHeart },
      { to: '/commands', label: 'Things to say', icon: MessageSquareQuote },
    ],
  },
  {
    label: 'Look & sound',
    items: [
      { to: '/studio', label: 'Face & chest', icon: Palette },
      { to: '/voice', label: 'Voice', icon: Mic },
      { to: '/wake', label: 'Wake word', icon: AudioLines },
    ],
  },
  {
    label: 'Connections',
    items: [
      { to: '/integrations', label: 'Weather & calendar', icon: CloudSun },
      { to: '/music', label: 'Music', icon: Music },
    ],
  },
  {
    label: 'Setup',
    items: [
      { to: '/robots/add', label: 'Add a robot', icon: Plus },
      { to: '/firmware', label: 'Build & flash', icon: Cpu },
      { to: '/diagnostics', label: 'Diagnostics', icon: Stethoscope },
      { to: '/about', label: 'System', icon: Info },
    ],
  },
]
const nav = groups.flatMap((g) => g.items)
const mobileNav = nav.filter((n) => ['/', '/today', '/remote', '/sound', '/studio'].includes(n.to))
const isActive = (to: string) => (to === '/' ? route.path === '/' || route.path.startsWith('/robots/') && route.path !== '/robots/add' : route.path.startsWith(to))

// A count on Diagnostics when something went wrong since you last looked, and a dot on System when a newer server is out.
const unseen = ref(0)
const { updates, refresh: refreshUpdates } = useUpdates()
const serverBehind = computed(() => Boolean(updates.value?.release))
usePoll(async () => {
  unseen.value = route.path === '/diagnostics' ? 0 : (await $fetch<{ unseen: number }>('/api/diagnostics/unseen').catch(() => null))?.unseen ?? unseen.value
  refreshUpdates()
}, 20_000)

// Mute, sound mode, volume and brightness: one tap away from every page.
const { today, refresh } = useToday()
usePoll(refresh, 8000)
const quickOpen = ref(false)
const soundIcon = computed(() => {
  const s = today.value?.sound
  if (s?.muted) return VolumeX
  return { normal: Volume2, soft: Volume1, visual: Eye, dnd: BellOff }[s?.mode ?? 'normal']
})
const soundLabel = computed(() => {
  const s = today.value?.sound
  if (s?.muted) return 'Muted'
  return soundModes.find((m) => m.key === (s?.mode ?? 'normal'))?.label ?? 'Normal'
})
const ringing = computed(() => today.value?.robots.filter((r) => r.ringing) ?? [])
async function stopRinging() {
  for (const r of ringing.value) await api(`/api/robots/${r.id}/stop`, { method: 'POST' })
  refresh()
}
const modes = [
  { value: 'light' as const, icon: Sun, label: 'Light' },
  { value: 'dark' as const, icon: Moon, label: 'Dark' },
  { value: 'system' as const, icon: Monitor, label: 'Auto' },
]
</script>

<template>
  <div class="min-h-dvh lg:pl-64 print:pl-0">
    <!-- Sidebar (desktop) -->
    <aside class="glass print:hidden fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r px-4 py-5 lg:flex">
      <NuxtLink to="/" class="mb-4 flex items-center gap-3 px-2">
        <span class="flex size-10 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
          <Bot class="size-6" />
        </span>
        <span>
          <span class="block text-lg leading-none font-extrabold tracking-tight">Pico-Bot</span>
          <span class="text-xs text-muted-foreground">desk companion</span>
        </span>
      </NuxtLink>
      <nav class="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1 pb-4" aria-label="Pages">
        <div v-for="group in groups" :key="group.label">
          <p class="mb-1 px-3 text-[11px] font-bold tracking-widest text-muted-foreground/80 uppercase">{{ group.label }}</p>
          <div class="flex flex-col gap-0.5">
            <NuxtLink
              v-for="item in group.items"
              :key="item.to"
              :to="item.to"
              class="flex items-center gap-3 rounded-xl px-3 py-1.5 text-sm font-semibold transition-colors"
              :class="isActive(item.to) ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'"
            >
              <component :is="item.icon" class="size-[18px]" />
              {{ item.label }}
              <span v-if="item.to === '/diagnostics' && unseen" class="ml-auto rounded-full bg-destructive px-1.5 text-[11px] font-bold text-white" :title="`${unseen} new problem${unseen === 1 ? '' : 's'}`">{{ unseen }}</span>
              <span v-else-if="item.to === '/about' && serverBehind" class="ml-auto size-2 rounded-full bg-primary" title="A newer version of the server is out" />
            </NuxtLink>
          </div>
        </div>
      </nav>
      <button
        type="button"
        class="mb-3 flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-colors hover:border-primary/50"
        :class="today?.sound.muted ? 'border-destructive/40 bg-destructive/10' : 'bg-background/50'"
        @click="quickOpen = true"
      >
        <span class="flex size-9 items-center justify-center rounded-xl" :class="today?.sound.muted ? 'bg-destructive/15 text-destructive' : 'bg-primary/15 text-primary'"><component :is="soundIcon" class="size-5" /></span>
        <span class="min-w-0 flex-1">
          <span class="block text-sm leading-tight font-bold">{{ soundLabel }}</span>
          <span class="block text-xs text-muted-foreground">Sound and brightness</span>
        </span>
        <SlidersHorizontal class="size-4 text-muted-foreground" />
      </button>
      <div class="flex items-center gap-2 rounded-2xl bg-muted/60 p-2" role="group" aria-label="Theme">
        <div class="flex gap-0.5 rounded-xl bg-background/60 p-0.5">
          <button
            v-for="m in modes"
            :key="m.value"
            type="button"
            class="flex size-7 items-center justify-center rounded-lg transition-colors"
            :class="mode === m.value ? 'bg-card-solid text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
            :title="`${m.label} theme`"
            :aria-label="`${m.label} theme`"
            :aria-pressed="mode === m.value"
            @click="mode = m.value"
          >
            <component :is="m.icon" class="size-4" />
          </button>
        </div>
        <div class="flex flex-1 justify-between px-1">
          <button
            v-for="a in accents"
            :key="a.key"
            type="button"
            class="size-5 rounded-full ring-offset-2 ring-offset-background transition-transform hover:scale-110"
            :class="accent === a.key && 'ring-2 ring-foreground/70'"
            :style="{ background: a.swatch }"
            :title="a.label"
            :aria-label="`${a.label} colour theme`"
            @click="accent = a.key"
          />
        </div>
      </div>
    </aside>

    <!-- Top bar (phone) -->
    <header class="glass print:hidden sticky top-0 z-30 flex items-center justify-between border-b px-4 py-3 lg:hidden">
      <NuxtLink to="/" class="flex items-center gap-2">
        <span class="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Bot class="size-5" /></span>
        <span class="font-extrabold">Pico-Bot</span>
      </NuxtLink>
      <div class="flex items-center gap-2">
        <button type="button" class="rounded-lg p-2 hover:bg-accent" :class="today?.sound.muted ? 'text-destructive' : 'text-muted-foreground'" :aria-label="`Sound and brightness (${soundLabel})`" @click="quickOpen = true">
          <component :is="soundIcon" class="size-5" />
        </button>
        <button type="button" class="rounded-lg p-2 text-muted-foreground hover:bg-accent" aria-label="Switch light and dark" @click="mode = mode === 'dark' ? 'light' : 'dark'">
          <Moon v-if="mode !== 'dark'" class="size-5" /><Sun v-else class="size-5" />
        </button>
        <NuxtLink to="/robots/add" class="rounded-lg bg-primary p-2 text-primary-foreground" aria-label="Add a robot"><Plus class="size-5" /></NuxtLink>
      </div>
    </header>

    <main class="mx-auto max-w-7xl px-4 pt-6 pb-28 sm:px-6 lg:px-10 lg:pt-10 lg:pb-12">
      <!-- A timer or alarm is going off: stop it from any page. -->
      <div v-if="ringing.length" class="print:hidden mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-warn/40 bg-warn/15 px-4 py-3">
        <BellRing class="size-5 shrink-0 animate-bounce" />
        <p class="min-w-0 flex-1 text-sm font-semibold">{{ ringing.map((r) => r.name).join(' and ') }} {{ ringing.length > 1 ? 'are' : 'is' }} ringing. Tap its head, talk to it, or stop it here.</p>
        <Button size="sm" class="rounded-full" @click="stopRinging">Stop</Button>
      </div>
      <slot />
    </main>

    <Dialog v-model:open="quickOpen">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sound and brightness</DialogTitle>
          <DialogDescription>For every robot. Changes are saved as you make them.</DialogDescription>
        </DialogHeader>
        <QuickControls compact />
        <DialogFooter>
          <Button variant="outline" as-child><NuxtLink to="/sound" @click="quickOpen = false">All sound and alert settings</NuxtLink></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Tab bar (phone) -->
    <nav class="glass print:hidden fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t pb-[env(safe-area-inset-bottom)] lg:hidden">
      <NuxtLink
        v-for="item in mobileNav"
        :key="item.to"
        :to="item.to"
        class="flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold"
        :class="isActive(item.to) ? 'text-primary' : 'text-muted-foreground'"
      >
        <component :is="item.icon" class="size-5" />
        {{ item.label.replace('My robots', 'Robots').replace('Sound & alerts', 'Sound').replace('Face & chest', 'Look') }}
      </NuxtLink>
    </nav>

    <!-- Toasts -->
    <div class="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 lg:bottom-6 lg:items-end">
      <TransitionGroup name="toast">
        <div
          v-for="t in toasts"
          :key="t.id"
          class="pointer-events-auto max-w-md rounded-2xl border px-4 py-3 text-sm font-medium shadow-xl backdrop-blur-xl"
          :class="t.tone === 'bad' ? 'border-destructive/30 bg-destructive/15 text-destructive' : t.tone === 'good' ? 'border-good/30 bg-good/15 text-foreground' : 'glass'"
        >
          {{ t.text }}
        </div>
      </TransitionGroup>
    </div>
  </div>
</template>

<style>
.toast-enter-active,
.toast-leave-active {
  transition: all 0.25s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
