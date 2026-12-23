<script setup lang="ts">
import { LockKeyhole, LoaderCircle } from '@lucide/vue'

definePageMeta({ layout: false })
const password = ref('')
const wrong = ref('')
const busy = ref(false)
async function signIn() {
  busy.value = true
  wrong.value = ''
  try {
    await $fetch('/api/auth/login', { method: 'POST', body: { password: password.value } })
    useState('auth').value = null
    const to = useRoute().query.to
    await navigateTo(typeof to === 'string' && to.startsWith('/') && !to.startsWith('//') ? to : '/')
  } catch (error) {
    wrong.value = (error as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That did not work.'
    password.value = ''
  }
  busy.value = false
}
</script>

<template>
  <main class="flex min-h-dvh items-center justify-center bg-background px-5 text-foreground">
    <Title>Sign in · Pico-Bot</Title>
    <form class="w-full max-w-sm space-y-5 rounded-3xl border bg-card px-6 py-8 shadow-xl" @submit.prevent="signIn">
      <div class="flex items-center gap-3">
        <img src="/favicon.svg" alt="" class="size-12" />
        <div>
          <h1 class="text-xl font-extrabold">Pico-Bot</h1>
          <p class="text-sm text-muted-foreground">This portal has a password.</p>
        </div>
      </div>
      <div class="space-y-2">
        <Label for="password">Password</Label>
        <Input id="password" v-model="password" type="password" autocomplete="current-password" autofocus />
        <p v-if="wrong" class="text-sm font-semibold text-destructive" role="alert">{{ wrong }}</p>
      </div>
      <Button type="submit" size="lg" class="w-full rounded-xl" :disabled="busy || !password">
        <LoaderCircle v-if="busy" class="animate-spin" /><LockKeyhole v-else /> Open the portal
      </Button>
      <p class="text-xs text-muted-foreground">Forgotten it? On the server, run <code class="font-mono">pico-bot password-reset</code>.</p>
    </form>
  </main>
</template>
