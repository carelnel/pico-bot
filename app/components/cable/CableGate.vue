<script setup lang="ts">
import { ExternalLink, Globe, LoaderCircle, Lock } from '@lucide/vue'
import type { CableTrouble } from '~/composables/useCable'

// Why the cable can't be used here, and the way out: another browser, or the portal's secure address.
const props = defineProps<{ trouble: CableTrouble; /** Added to the page's address, to take along what was filled in. */ carry?: string }>()
interface Secure { allowed: boolean; open: boolean; port: number; problem: string | null }
const secure = ref<Secure | null>(null)
const switching = ref(false)
watch(() => props.trouble, async (t) => {
  if (t === 'address') secure.value = (await $fetch<{ secure: Secure }>('/api/virtual').catch(() => null))?.secure ?? null
}, { immediate: true })
async function switchOn() {
  switching.value = true
  const s = await api<Secure>('/api/virtual/secure', { method: 'PUT', body: { on: true } })
  if (s) secure.value = s
  switching.value = false
}
const route = useRoute()
const url = computed(() => (secure.value && import.meta.client ? `https://${location.hostname}:${secure.value.port}${route.path}${props.carry ?? ''}` : ''))
</script>

<template>
  <div v-if="trouble === 'browser'" class="flex gap-3 rounded-2xl bg-warn/15 px-4 py-3 text-sm">
    <Globe class="size-5 shrink-0 text-warn-text" />
    <p><b>This browser can't reach a USB cable.</b> Open this page in <b>Chrome</b> or <b>Edge</b> on a computer (Windows, Mac or Linux). Phones, Firefox and Safari can't do it. Thonny still works everywhere: the steps are on <NuxtLink to="/firmware#step-by-step-setting-up-the-board" class="font-semibold text-primary">Build &amp; flash</NuxtLink>.</p>
  </div>
  <div v-else-if="trouble === 'address'" class="space-y-3 rounded-2xl bg-muted/50 p-4 text-sm">
    <p class="flex items-center gap-2 font-bold"><Lock class="size-4 text-primary" /> One step first: the portal's secure address</p>
    <p class="text-pretty text-muted-foreground">Browsers only let a page use the USB cable when the page is secure (https), and this address is plain http. The portal can open a second, secure address for it.</p>
    <p v-if="secure && !secure.allowed" class="font-semibold text-warn-text">It is switched off on this server (PICO_BOT_SECURE_PORTAL=off in its env file).</p>
    <template v-else-if="secure?.open">
      <a :href="url" class="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground"><ExternalLink class="size-4" /> Open the secure address</a>
      <p class="text-xs text-pretty text-muted-foreground">Your browser warns that the connection isn't private: the certificate is this server's own, and nobody signed it. Choose <b>Advanced</b>, then <b>Proceed</b> (Edge: <b>Continue</b>).{{ carry ? ' What you filled in here comes along, except the Wi-Fi password and the server address.' : '' }}</p>
    </template>
    <template v-else>
      <Button class="rounded-xl" :disabled="switching || !secure" @click="switchOn"><LoaderCircle v-if="switching" class="animate-spin" /><Lock v-else /> Switch it on</Button>
      <p v-if="secure?.problem" class="font-semibold text-warn-text">{{ secure.problem }}</p>
      <p class="text-xs text-pretty text-muted-foreground">Opens port {{ secure?.port ?? 8099 }} on this server for the portal, with the same password (if you set one). You can switch it off again on the Virtual robot page.</p>
    </template>
  </div>
</template>
