<script setup lang="ts">
import { Download, LifeBuoy, LoaderCircle, Power } from '@lucide/vue'

// A robot that crashed three times in a row stops trying and waits, with nothing running but its
// Wi-Fi. It does only two things then: fetch its program again, or restart. This card offers both.
const props = defineProps<{ robotId: string; name: string }>()
const busy = ref<'update' | 'restart' | null>(null)
async function update() {
  busy.value = 'update'
  if (await api(`/api/robots/${props.robotId}/update`, { method: 'POST' })) useToast().good(`${props.name} is fetching its program again. It restarts by itself when it has it.`)
  busy.value = null
}
async function restart() {
  busy.value = 'restart'
  if (await api(`/api/robots/${props.robotId}/commands`, { method: 'POST', body: { type: 'reboot' } })) useToast().good(`${props.name} is restarting.`)
  busy.value = null
}
</script>

<template>
  <div class="rounded-2xl border border-destructive/40 bg-destructive/10 px-5 py-4" role="status">
    <div class="flex flex-wrap items-center gap-3">
      <LifeBuoy class="size-5 shrink-0 text-destructive" />
      <div class="min-w-[13rem] flex-1">
        <p class="font-bold">{{ name }} is in rescue mode</p>
        <p class="text-sm text-muted-foreground">
          It crashed three times in a row, so it stopped and is waiting for you. Its face, voice and everything else are off until you update or restart it.
          Updating fetches a fresh copy of its program, which is the usual fix. <NuxtLink to="/diagnostics#what-went-wrong" class="font-semibold text-primary">See what went wrong</NuxtLink>
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button :disabled="busy !== null" @click.prevent="update"><LoaderCircle v-if="busy === 'update'" class="animate-spin" /><Download v-else /> Update it</Button>
        <Button variant="outline" :disabled="busy !== null" @click.prevent="restart"><LoaderCircle v-if="busy === 'restart'" class="animate-spin" /><Power v-else /> Restart</Button>
      </div>
    </div>
  </div>
</template>
