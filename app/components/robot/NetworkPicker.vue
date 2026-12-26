<script setup lang="ts">
import { LoaderCircle, Lock, Radar } from '@lucide/vue'
import type { NearbyNetwork } from '~~/shared/protocol'
import { signalWords } from '~~/shared/signal'

/**
 * A network's name, picked from what a robot hears around it. Typing it stays possible: a new
 * house, a network that hides its name, or no robot switched on to listen.
 */
const props = defineProps<{ /** The robot that listens. Without one, any robot that can. */ robotId?: string; placeholder?: string }>()
const model = defineModel<string>({ required: true })

const { robots } = useRobots()
const ear = computed(() => {
  const can = (robots.value ?? []).filter((r) => {
    const [major = 0, minor = 0] = (r.firmware ?? '0').split('.').map(Number)
    return !r.virtual && r.online && r.state.mode !== 'rescue' && (r.firmware === 'sim' || major > 0 || minor >= 17)
  })
  return props.robotId ? can.find((r) => r.id === props.robotId) : can[0]
})

const LOOK_S = 60
const now = ref(Date.now())
const since = ref(0)
const listener = ref('')
const nets = ref<NearbyNetwork[] | null>(null)
const failed = ref(false)
const looking = computed(() => since.value > 0 && now.value - since.value < LOOK_S * 1000)
async function look() {
  if (!ear.value) return
  const id = ear.value.id
  failed.value = false
  if (!(await api(`/api/robots/${id}/commands`, { method: 'POST', body: { type: 'wifi_scan', seconds: LOOK_S } }))) return
  listener.value = id
  nets.value = null
  now.value = since.value = Date.now()
}
usePoll(async () => {
  now.value = Date.now()
  if (!looking.value) {
    if (since.value && !nets.value) failed.value = true
    return
  }
  const r = await $fetch<{ list: { at: string; nets: NearbyNetwork[] } | null }>(`/api/robots/${listener.value}/networks`).catch(() => null)
  if (r?.list && Date.parse(r.list.at) >= since.value) nets.value = r.list.nets
}, 2000)
const all = ref(false)
const shown = computed(() => (all.value ? (nets.value ?? []) : (nets.value ?? []).slice(0, 6)))
const tones = { good: 'text-good', warn: 'text-warn-text', bad: 'text-destructive' }
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap gap-2">
      <Input v-model="model" maxlength="32" autocapitalize="off" autocomplete="off" spellcheck="false" :placeholder="placeholder" class="min-w-44 flex-1" />
      <Button v-if="ear" type="button" variant="secondary" :disabled="looking && !nets" @click="look"><LoaderCircle v-if="looking && !nets" class="animate-spin" /><Radar v-else /> {{ nets ? 'Look again' : 'Pick from a list' }}</Button>
    </div>
    <p v-if="looking && !nets" class="text-xs text-muted-foreground" role="status">{{ ear?.name ?? 'The robot' }} is listening for networks. That takes a few seconds.</p>
    <p v-else-if="failed" class="text-xs text-muted-foreground" role="status">The robot didn't send a list. Try again, or type the name.</p>
    <p v-else-if="nets && !nets.length" class="text-xs text-muted-foreground" role="status">It hears no networks. These boards only hear 2.4 GHz.</p>
    <ul v-else-if="nets" class="divide-y overflow-hidden rounded-xl border" aria-label="Networks it hears">
      <li v-for="n in shown" :key="n.ssid">
        <button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent" :class="model === n.ssid && 'bg-primary/10'" :aria-pressed="model === n.ssid" @click="model = n.ssid">
          <span class="min-w-0 flex-1 truncate font-semibold">{{ n.ssid }}</span>
          <Lock v-if="n.locked" class="size-3 shrink-0 text-muted-foreground" aria-label="needs a password" />
          <span class="shrink-0 text-xs first-letter:uppercase" :class="tones[signalWords(n.rssi).state]">{{ signalWords(n.rssi).label }} signal</span>
        </button>
      </li>
    </ul>
    <button v-if="(nets?.length ?? 0) > 6" type="button" class="text-xs font-semibold text-primary hover:underline" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${nets!.length}` }}</button>
  </div>
</template>
