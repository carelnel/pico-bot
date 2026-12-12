<script setup lang="ts">
import { AudioLines, Bot, CloudSun, Cpu, House, Info, MessageSquareQuote, Mic, Monitor, Moon, Palette, Plus, Smile, Sparkles, Sun } from '@lucide/vue'
import { accents, useTheme } from '~/composables/useTheme'

const { mode, accent } = useTheme()
const { toasts } = useToast()
const route = useRoute()

const nav = [
  { to: '/', label: 'My robots', icon: House },
  { to: '/robots/add', label: 'Add a robot', icon: Plus },
  { to: '/studio', label: 'Face & chest', icon: Palette },
  { to: '/voice', label: 'Voice', icon: Mic },
  { to: '/wake', label: 'Wake word', icon: AudioLines },
  { to: '/ai', label: 'Brain (AI)', icon: Sparkles },
  { to: '/personality', label: 'Personality', icon: Smile },
  { to: '/commands', label: 'Voice commands', icon: MessageSquareQuote },
  { to: '/integrations', label: 'Weather & calendar', icon: CloudSun },
  { to: '/firmware', label: 'Build & flash', icon: Cpu },
  { to: '/about', label: 'System', icon: Info },
]
const mobileNav = nav.filter((n) => ['/', '/studio', '/voice', '/ai', '/firmware'].includes(n.to))
const isActive = (to: string) => (to === '/' ? route.path === '/' || route.path.startsWith('/robots/') && route.path !== '/robots/add' : route.path.startsWith(to))
const modes = [
  { value: 'light' as const, icon: Sun, label: 'Light' },
  { value: 'dark' as const, icon: Moon, label: 'Dark' },
  { value: 'system' as const, icon: Monitor, label: 'Auto' },
]
</script>

<template>
  <div class="min-h-dvh lg:pl-64 print:pl-0">
    <!-- Sidebar (desktop) -->
    <aside class="glass print:hidden fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r px-4 py-6 lg:flex">
      <NuxtLink to="/" class="mb-8 flex items-center gap-3 px-2">
        <span class="flex size-10 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
          <Bot class="size-6" />
        </span>
        <span>
          <span class="block text-lg leading-none font-extrabold tracking-tight">Pico-Bot</span>
          <span class="text-xs text-muted-foreground">desk companion</span>
        </span>
      </NuxtLink>
      <nav class="flex flex-1 flex-col gap-1">
        <NuxtLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors"
          :class="isActive(item.to) ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'"
        >
          <component :is="item.icon" class="size-[18px]" />
          {{ item.label }}
        </NuxtLink>
      </nav>
      <div class="space-y-3 rounded-2xl bg-muted/60 p-3">
        <p class="text-xs font-semibold text-muted-foreground">Theme</p>
        <div class="grid grid-cols-3 gap-1 rounded-xl bg-background/60 p-1">
          <button
            v-for="m in modes"
            :key="m.value"
            type="button"
            class="flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[11px] font-semibold transition-colors"
            :class="mode === m.value ? 'bg-card-solid text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
            @click="mode = m.value"
          >
            <component :is="m.icon" class="size-4" />{{ m.label }}
          </button>
        </div>
        <div class="flex justify-between px-1">
          <button
            v-for="a in accents"
            :key="a.key"
            type="button"
            class="size-6 rounded-full ring-offset-2 ring-offset-background transition-transform hover:scale-110"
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
        <button type="button" class="rounded-lg p-2 text-muted-foreground hover:bg-accent" aria-label="Switch light and dark" @click="mode = mode === 'dark' ? 'light' : 'dark'">
          <Moon v-if="mode !== 'dark'" class="size-5" /><Sun v-else class="size-5" />
        </button>
        <NuxtLink to="/robots/add" class="rounded-lg bg-primary p-2 text-primary-foreground" aria-label="Add a robot"><Plus class="size-5" /></NuxtLink>
      </div>
    </header>

    <main class="mx-auto max-w-7xl px-4 pt-6 pb-28 sm:px-6 lg:px-10 lg:pt-10 lg:pb-12">
      <slot />
    </main>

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
        {{ item.label.replace(' (AI)', '').replace('Build & flash', 'Firmware').replace('My robots', 'Robots') }}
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
