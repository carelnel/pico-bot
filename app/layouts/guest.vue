<script setup lang="ts">
import type { Auth } from '~/composables/useAuth'
import { Bot, WifiOff } from '@lucide/vue'

// Around Remote for somebody with a guest link: the robot's name for it, and nothing that leads elsewhere.
const auth = useAuth()
const { refresh, reachable } = useToday()
usePoll(useRobots().refresh, 8000)
usePoll(refresh, 8000)
const { load } = useSettings()
watch(reachable, (up) => up && load())

// The link can run out or be taken back while this page is open.
const over = ref(false)
usePoll(async () => {
  const now = await $fetch<Auth>('/api/auth').catch(() => null)
  if (now) over.value = !now.guest && !now.signedIn && now.passwordSet
}, 15_000)
const until = computed(() => auth.value?.guest?.until ? `This link works until ${new Date(auth.value.guest.until).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}.` : '')
</script>

<template>
  <div class="min-h-dvh">
    <header class="glass sticky top-0 z-30 flex items-center gap-2 border-b px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
      <span class="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Bot class="size-5" /></span>
      <span class="font-extrabold">Pico-Bot</span>
      <span class="ml-auto rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground">Guest</span>
    </header>
    <main id="content" class="mx-auto max-w-7xl px-4 pt-6 pb-16 sm:px-6">
      <div v-if="over" class="mx-auto mt-10 max-w-md space-y-3 rounded-3xl border bg-card p-8 text-center" role="alert">
        <h1 class="text-xl font-extrabold">This link has ended</h1>
        <p class="text-sm text-muted-foreground">It ran out or was taken back. Ask for a new one to go on.</p>
      </div>
      <template v-else>
        <div v-if="!reachable" role="alert" class="mb-6 flex items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3">
          <WifiOff class="size-5 shrink-0 text-destructive" />
          <p class="min-w-0 flex-1 text-sm"><span class="font-bold">Can't reach the robot's server.</span> Check that this device is on the same Wi-Fi as the robot.</p>
        </div>
        <slot />
        <p class="mx-auto mt-6 max-w-2xl text-xs text-muted-foreground">{{ until }} <NuxtLink to="/login" class="font-semibold text-primary">Sign in with the password</NuxtLink></p>
      </template>
    </main>
    <ConfirmDialog />
    <AppToasts />
  </div>
</template>
