<script setup lang="ts">
import { LoaderCircle } from '@lucide/vue'

// Where a guest link arrives. Its secret is behind the #; it is swapped for a cookie and leaves the address bar.
definePageMeta({ layout: false })
const wrong = ref('')
onMounted(async () => {
  const token = decodeURIComponent(location.hash.slice(1))
  history.replaceState(history.state, '', '/guest')
  try {
    if (token) await $fetch('/api/auth/guest', { method: 'POST', body: { token } })
    useAuth().value = null
    await navigateTo('/remote', { replace: true })
  } catch (error) {
    wrong.value = errorText(error)
  }
})
</script>

<template>
  <main class="flex min-h-dvh items-center justify-center bg-background px-5 text-foreground">
    <Title>Remote · Pico-Bot</Title>
    <div class="w-full max-w-sm space-y-4 rounded-3xl border bg-card px-6 py-8 text-center shadow-xl">
      <img src="/favicon.svg" alt="" class="mx-auto size-14" />
      <template v-if="wrong">
        <h1 class="text-xl font-extrabold">This link doesn't open</h1>
        <p class="text-sm text-muted-foreground" role="alert">{{ wrong }}</p>
      </template>
      <p v-else class="flex items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle class="size-4 animate-spin" /> Opening the remote…</p>
    </div>
  </main>
</template>
