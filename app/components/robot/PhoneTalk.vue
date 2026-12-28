<script setup lang="ts">
import { Check, ExternalLink, LoaderCircle, Lock, Mic } from '@lucide/vue'
import type { PhoneAnswer } from '~/composables/usePhoneTalk'

/**
 * A big button on Remote: speak into the phone, and the robot answers, over there. On a plain http
 * address a browser gives a page no microphone; then the button says so and shows the way.
 */
const props = defineProps<{ robotId: string; name: string; guest?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ answer: [PhoneAnswer]; listening: []; thinking: [] }>()
const { stage, level, talk, finish, cancel, mic } = usePhoneTalk(toRef(props, 'robotId'))
const auth = useAuth()
const { status, origin, opening, open: openSecure } = useSecureAddress()
const trouble = ref<'insecure' | 'denied' | 'none' | null>(null)
const silence = ref(false)
const url = computed(() => (origin.value ? `${origin.value}/remote?robot=${encodeURIComponent(props.robotId)}` : ''))

watch(stage, (s) => {
  if (s === 'listening') emit('listening')
  else if (s === 'thinking') emit('thinking')
})

async function press() {
  if (stage.value === 'listening') return finish()
  if (stage.value !== 'idle') return
  silence.value = false
  const may = mic()
  trouble.value = may === 'ok' ? null : may
  if (may !== 'ok') return
  const answer = await talk()
  // (Refused just now, in the browser's own question.)
  if (mic() === 'denied') trouble.value = 'denied'
  if (!answer) return
  silence.value = !answer.heard
  if (answer.heard) emit('answer', answer)
}
const words = computed(() => ({ idle: `Talk to ${props.name}`, opening: 'One moment', listening: 'Tap when done', thinking: `${props.name} is thinking` })[stage.value])
</script>

<template>
  <div class="space-y-2">
    <button
      type="button" class="relative flex h-16 w-full items-center justify-center gap-2.5 overflow-hidden rounded-2xl px-4 font-extrabold transition-colors disabled:opacity-60"
      :class="stage === 'listening' ? 'bg-destructive text-white' : 'bg-primary text-primary-foreground'"
      :disabled="disabled || stage === 'opening' || stage === 'thinking'" @click="press"
    >
      <span v-if="stage === 'listening'" class="absolute inset-y-0 left-0 bg-white/20 transition-[width] duration-100" :style="{ width: `${Math.min(100, Math.round(level * 400))}%` }" aria-hidden="true" />
      <LoaderCircle v-if="stage === 'opening' || stage === 'thinking'" class="relative size-6 shrink-0 animate-spin" /><Check v-else-if="stage === 'listening'" class="relative size-6 shrink-0" /><Mic v-else class="relative size-6 shrink-0" />
      <span class="relative min-w-0 truncate" aria-live="polite">{{ words }}</span>
    </button>
    <div v-if="stage === 'listening'" class="flex justify-center"><Button variant="ghost" size="sm" class="rounded-xl" @click="cancel">Never mind</Button></div>
    <p v-else-if="silence" class="text-center text-sm text-muted-foreground" role="status">No words came through. Tap and speak right away, close to the phone.</p>
    <p v-else-if="!trouble && stage === 'idle'" class="text-center text-xs text-muted-foreground">Speak into this phone. {{ name }} answers out loud, over there.</p>

    <div v-if="trouble === 'insecure'" class="space-y-3 rounded-2xl bg-muted/50 p-4 text-sm" role="status">
      <template v-if="guest">
        <p class="font-bold">The microphone doesn't work at this address</p>
        <p class="text-pretty text-muted-foreground">Browsers only give it to a secure (https) page. The microphone key on your phone's keyboard does work: tap the box below and dictate.</p>
      </template>
      <template v-else>
        <p class="flex items-center gap-2 font-bold"><Lock class="size-4 text-primary" /> One step first: the portal's secure address</p>
        <p class="text-pretty text-muted-foreground">Browsers only give a page the microphone when the page is secure (https), and this address is plain http. The portal has a second, secure address for that.</p>
        <p v-if="status && !status.allowed" class="font-semibold text-warn-text">It is switched off on this server (PICO_BOT_SECURE_PORTAL=off in its env file).</p>
        <template v-else-if="url">
          <a :href="url" class="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground"><ExternalLink class="size-4" /> Open Remote there</a>
          <p class="text-xs text-pretty text-muted-foreground">The first time, your browser warns that the connection isn't private: the certificate is this server's own, and nobody signed it. Choose <b>Advanced</b> (iPhone: <b>Show Details</b>), then continue.{{ auth?.passwordSet ? ' You sign in once more there.' : '' }} If Remote is on your home screen, add it again from that address.</p>
        </template>
        <template v-else>
          <Button class="rounded-xl" :disabled="opening || !status" @click="openSecure"><LoaderCircle v-if="opening" class="animate-spin" /><Lock v-else /> Switch it on</Button>
          <p v-if="status?.problem" class="font-semibold text-warn-text">{{ status.problem }}</p>
          <p class="text-xs text-pretty text-muted-foreground">Opens port {{ status?.port ?? 8099 }} on this server for the portal{{ auth?.passwordSet ? ', with the same password' : '' }}. You can switch it off again on the Virtual robot page.</p>
        </template>
        <p class="text-xs text-pretty text-muted-foreground">Until then, the microphone key on your phone's keyboard works in the box below.</p>
      </template>
    </div>
    <p v-else-if="trouble === 'denied'" class="rounded-2xl bg-warn/15 px-4 py-3 text-sm text-pretty" role="status">This browser was told not to let the portal use the microphone. Allow it in the site's settings (the icon beside the address), then reload this page.</p>
    <p v-else-if="trouble === 'none'" class="rounded-2xl bg-warn/15 px-4 py-3 text-sm" role="status">This browser has no microphone to offer. Type to {{ name }} below instead.</p>
  </div>
</template>
