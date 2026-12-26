<script setup lang="ts">
// Rain, the sea, a fan or white noise on the robot's own speaker, and the stop timer, which works
// for whatever is playing.
import { AudioLines, CloudRain, Fan, MoonStar, Square, Waves } from '@lucide/vue'
import type { NoiseKey } from '~~/shared/sounds'
import { noises } from '~~/shared/sounds'

const props = defineProps<{ robotId: string; noise: string | null; playing: boolean; stopsIn: number | null }>()
const emit = defineEmits<{ changed: [] }>()

const icons: Record<NoiseKey, unknown> = { rain: CloudRain, sea: Waves, fan: Fan, white: AudioLines }
const lengths = [{ value: '0', label: 'Plays on' }, { value: '15', label: '15 min' }, { value: '30', label: '30 min' }, { value: '60', label: '1 hour' }, { value: '480', label: '8 hours' }]
/** For the next sound to be started; changing it while something plays sets that one's timer too. */
const minutes = ref('30')
const busy = ref(false)

async function send(body: Record<string, unknown>) {
  busy.value = true
  const r = await api('/api/music/play', { method: 'POST', body: { robotId: props.robotId || undefined, ...body } })
  busy.value = false
  emit('changed')
  return r
}
const seconds = () => (Number(minutes.value) ? Number(minutes.value) * 60 : null)
const play = (noise: NoiseKey) => send(props.noise === noise ? { action: 'stop' } : { action: 'noise', noise, seconds: seconds() })
function choose(value: string) {
  minutes.value = value
  if (props.playing) void send({ action: 'timer', seconds: seconds() })
}
const left = computed(() => {
  if (props.stopsIn === null) return ''
  const m = Math.round(props.stopsIn / 60)
  return m >= 90 ? `Stops in about ${Math.round(m / 60)} hours.` : m >= 2 ? `Stops in ${m} minutes.` : 'Stops in a minute.'
})
</script>

<template>
  <Card class="gap-5 px-6">
    <div class="flex items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><MoonStar class="size-5" /></span>
      <div class="min-w-0 flex-1">
        <h2 class="text-lg font-extrabold">Sleep and focus sounds</h2>
        <p class="text-sm text-muted-foreground">On the robot's own speaker, made by your server. They go on after you ask it something.</p>
      </div>
    </div>
    <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <button
        v-for="n in noises"
        :key="n.key"
        type="button"
        class="flex flex-col items-center gap-2 rounded-2xl border px-3 py-4 text-sm font-bold transition-colors disabled:opacity-60"
        :class="noise === n.key ? 'border-primary bg-primary/15 text-primary' : 'bg-background/40 hover:border-primary/50'"
        :aria-pressed="noise === n.key"
        :title="n.blurb"
        :disabled="busy"
        @click="play(n.key)"
      >
        <component :is="noise === n.key ? Square : icons[n.key]" class="size-6" />
        {{ n.label }}
      </button>
    </div>
    <div>
      <p class="mb-2 text-sm font-bold">Stop after</p>
      <Segmented :model-value="minutes" size="sm" :options="lengths" aria-label="Stop after" @update:model-value="choose(String($event))" />
      <p class="mt-2 text-xs text-muted-foreground" aria-live="polite">
        {{ left || (playing ? 'Plays until you stop it.' : 'Works for music and radio too.') }} Say “play the sea for an hour” or “stop in thirty minutes”.
      </p>
    </div>
  </Card>
</template>
