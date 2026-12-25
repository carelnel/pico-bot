<script setup lang="ts">
import { BellOff, Eye, Moon, Volume1, Volume2, VolumeX } from '@lucide/vue'
import { soundModes } from '~~/shared/settings'
import type { SoundMode } from '~~/shared/settings'

/**
 * The controls people reach for most, in one place: mute, how alerts arrive, the volume and how
 * bright the screen and the chest are. Every change is saved at once and reaches the robot within
 * a few seconds. For the robot that is picked: give it that robot's id as key.
 */
const props = defineProps<{ compact?: boolean }>()
const { settings, robotId, load, save } = useSettings({ hold: true })
const { today, refresh } = useToday()
usePoll(refresh, 8000)

const icons: Record<SoundMode, unknown> = { normal: Volume2, soft: Volume1, visual: Eye, dnd: BellOff }
const sound = computed(() => today.value?.robots.find((r) => r.id === robotId.value)?.sound ?? settings.value?.sound)
const night = computed(() => today.value?.robots.find((r) => r.id === robotId.value)?.sound.night)
const untilText = computed(() => {
  const until = settings.value?.sound.modeUntil
  if (!until) return ''
  return `until ${new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
})

const forMinutes = ref(0)
async function setMode(mode: SoundMode) {
  const r = await api<{ settings: unknown }>('/api/sound', { method: 'POST', body: { robot: robotId.value ?? undefined, mode, ...(forMinutes.value && mode !== 'normal' ? { forMinutes: forMinutes.value } : {}) } })
  if (r) await Promise.all([refresh(), load()])
}
async function toggleMute() {
  const r = await api('/api/sound', { method: 'POST', body: { robot: robotId.value ?? undefined, muted: !sound.value?.muted } })
  if (r) await Promise.all([refresh(), load()])
}

// Sliders save a moment after you let go.
const volume = ref(70)
const screen = ref(80)
const chest = ref(40)
watch(settings, (s) => {
  if (!s) return
  volume.value = s.voice.volume
  screen.value = s.face.brightness
  chest.value = s.chest.brightness
}, { immediate: true })
let timer: ReturnType<typeof setTimeout> | undefined
function later(fn: () => unknown) {
  clearTimeout(timer)
  timer = setTimeout(fn, 400)
}
const setVolume = () => later(() => save('voice', { volume: volume.value }, true))
const setScreen = () => later(() => save('face', { brightness: screen.value }, true))
const setChest = () => later(() => save('chest', { brightness: chest.value }, true))
</script>

<template>
  <div v-if="settings" class="space-y-5">
    <div class="flex items-center gap-3">
      <button
        type="button"
        class="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl border text-sm font-bold transition-colors"
        :class="sound?.muted ? 'border-destructive/40 bg-destructive/15 text-destructive' : 'bg-background/50 hover:border-primary/50'"
        :aria-pressed="sound?.muted"
        @click="toggleMute"
      >
        <component :is="sound?.muted ? VolumeX : Volume2" class="size-5" />
        {{ sound?.muted ? 'Muted. Tap to unmute' : 'Mute' }}
      </button>
      <span v-if="night" class="inline-flex items-center gap-1 rounded-full bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary"><Moon class="size-3.5" /> Night mode is on</span>
    </div>

    <div>
      <div class="mb-2 flex items-baseline justify-between gap-2">
        <p class="text-sm font-semibold">How it gets your attention</p>
        <p v-if="untilText" class="text-xs text-muted-foreground">{{ untilText }}</p>
      </div>
      <div class="grid grid-cols-2 gap-2" :class="!props.compact && 'sm:grid-cols-4'">
        <button
          v-for="m in soundModes"
          :key="m.key"
          type="button"
          class="rounded-xl border px-3 py-2.5 text-left transition-colors"
          :class="settings.sound.mode === m.key ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'"
          :aria-pressed="settings.sound.mode === m.key"
          @click="setMode(m.key)"
        >
          <span class="flex items-center gap-2 text-sm font-bold"><component :is="icons[m.key]" class="size-4" />{{ m.label }}</span>
          <span v-if="!props.compact" class="mt-1 block text-xs text-muted-foreground">{{ m.blurb }}</span>
        </button>
      </div>
      <label class="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
        Quiet modes last
        <Select v-model.number="forMinutes" class="h-8 w-auto text-xs">
          <option :value="0">until I change it</option>
          <option :value="30">30 minutes</option>
          <option :value="60">1 hour</option>
          <option :value="120">2 hours</option>
          <option :value="240">4 hours</option>
        </Select>
      </label>
    </div>

    <div class="grid gap-4" :class="!props.compact && 'sm:grid-cols-3'">
      <label class="block text-sm font-semibold">
        <span class="flex justify-between"><span>Volume</span><span class="font-normal text-muted-foreground">{{ sound?.muted ? 'muted' : `${volume}%` }}</span></span>
        <input v-model.number="volume" type="range" min="0" max="100" step="5" class="mt-2 w-full" aria-label="Volume" @input="setVolume" />
      </label>
      <label class="block text-sm font-semibold">
        <span class="flex justify-between"><span>Screen brightness</span><span class="font-normal text-muted-foreground">{{ screen }}%</span></span>
        <input v-model.number="screen" type="range" min="5" max="100" step="5" class="mt-2 w-full" aria-label="Screen brightness" @input="setScreen" />
      </label>
      <label class="block text-sm font-semibold">
        <span class="flex justify-between"><span>Chest brightness</span><span class="font-normal text-muted-foreground">{{ chest }}%</span></span>
        <input v-model.number="chest" type="range" min="1" max="100" step="1" class="mt-2 w-full" aria-label="Chest brightness" @input="setChest" />
      </label>
    </div>
  </div>
</template>
