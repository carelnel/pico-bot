<script setup lang="ts">
import { DoorOpen, LoaderCircle, Moon, Music, Square, Sun, SunDim, Volume2, VolumeX } from '@lucide/vue'
import type { RobotSummary } from '~~/shared/protocol'
import type { RoomAction } from '~~/shared/rooms'

// The house by room: one row for each, with what you can do to every robot in it at once.
const props = defineProps<{ robots: RobotSummary[] }>()
const { today, refresh: refreshToday } = useToday()
const { load: loadSettings } = useSettings()
const { refresh: refreshRobots } = useRobots()

const rooms = computed(() => {
  const by = new Map<string, RobotSummary[]>()
  for (const r of props.robots) if (r.room) by.set(r.room, [...(by.get(r.room) ?? []), r])
  const list = [...by].sort(([a], [b]) => a.localeCompare(b)).map(([name, robots]) => ({ name, room: name as string | undefined, robots }))
  return list.length > 1 ? [{ name: 'Every room', room: undefined, robots: props.robots }, ...list] : list
})
const homeless = computed(() => props.robots.filter((r) => !r.room))

const DIM = 15
const muted = (robots: RobotSummary[]) => robots.every((r) => today.value?.robots.find((t) => t.id === r.id)?.sound.muted)
const dimmed = (robots: RobotSummary[]) => robots.every((r) => (settingsOf(r.id)?.face.brightness ?? 100) <= DIM)
const playing = (robots: RobotSummary[]) => robots.some((r) => r.online && r.state.music)
const asleep = (robots: RobotSummary[]) => robots.some((r) => r.online) && robots.filter((r) => r.online).every((r) => r.state.mode === 'sleeping')
const online = (robots: RobotSummary[]) => robots.some((r) => r.online)

const words: Record<string, string> = { mute: 'muted', unmute: 'may speak again', dim: 'dimmed', brighten: 'bright again', play: 'has music', music_stop: 'is quiet again', sleep: 'goes to sleep', wake: 'wakes up' }
const busy = ref('')
async function act(row: { name: string; room?: string }, action: RoomAction) {
  busy.value = `${row.name}:${action}`
  const r = await api<{ title: string | null }>('/api/rooms/do', { method: 'POST', body: { action, ...(row.room ? { room: row.room } : {}) } })
  if (r) {
    useToast().good(r.title ? `${row.name}: playing ${r.title}.` : `${row.name}: ${words[action]}.`)
    await Promise.all([refreshToday(), loadSettings(), refreshRobots()])
  }
  busy.value = ''
}
const buttons = (robots: RobotSummary[]) => [
  muted(robots) ? { action: 'unmute' as const, label: 'Unmute', icon: Volume2, on: true } : { action: 'mute' as const, label: 'Mute', icon: VolumeX },
  dimmed(robots) ? { action: 'brighten' as const, label: 'Brighten', icon: Sun, on: true } : { action: 'dim' as const, label: 'Dim', icon: SunDim },
  playing(robots) ? { action: 'music_stop' as const, label: 'Stop music', icon: Square, on: true, needs: true } : { action: 'play' as const, label: 'Play music', icon: Music, needs: true },
  asleep(robots) ? { action: 'wake' as const, label: 'Wake up', icon: Sun, on: true, needs: true } : { action: 'sleep' as const, label: 'Sleep', icon: Moon, needs: true },
]
</script>

<template>
  <Card class="gap-4 px-5 py-5 sm:px-6">
    <div class="flex items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><DoorOpen class="size-5" /></span>
      <div class="min-w-0">
        <h2 class="text-lg font-extrabold">Rooms</h2>
        <p class="text-sm text-muted-foreground">One tap for every robot in a room. Or say it: “mute the kitchen”, “play some jazz in the lounge”.</p>
      </div>
    </div>
    <ul v-if="rooms.length" class="space-y-2">
      <li v-for="row in rooms" :key="row.name" class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-background/40 px-4 py-3">
        <div class="min-w-0 flex-1 basis-40">
          <p class="truncate font-bold">{{ row.name }}</p>
          <p class="truncate text-xs text-muted-foreground">{{ row.robots.map((r) => r.name).join(', ') }}{{ online(row.robots) ? '' : ' · switched off' }}</p>
        </div>
        <div class="flex gap-1.5 max-sm:w-full">
          <button
            v-for="b in buttons(row.robots)"
            :key="b.action"
            type="button"
            class="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 max-sm:min-h-12 max-sm:flex-1 max-sm:flex-col max-sm:gap-1 max-sm:rounded-xl max-sm:px-0.5 max-sm:text-[0.7rem] max-sm:leading-none"
            :class="b.on ? 'border-primary bg-primary/10' : 'bg-background/60 hover:border-primary/60 hover:text-primary'"
            :aria-label="`${b.label}: ${row.name}`"
            :title="b.label"
            :disabled="busy.startsWith(`${row.name}:`) || (b.needs && !online(row.robots))"
            @click="act(row, b.action)"
          >
            <LoaderCircle v-if="busy === `${row.name}:${b.action}`" class="size-4 animate-spin" /><component :is="b.icon" v-else class="size-4" /> <span>{{ b.label }}</span>
          </button>
        </div>
      </li>
    </ul>
    <div v-if="homeless.length" class="space-y-2">
      <p class="text-sm font-bold">{{ rooms.length ? 'Without a room' : 'Where does each one live?' }}</p>
      <div v-for="r in homeless" :key="r.id" class="flex flex-wrap items-start gap-x-3 gap-y-1.5 text-sm">
        <span class="py-1 font-semibold">{{ r.name }}</span>
        <RoomPicker :robot-id="r.id" :name="r.name" :room="r.room" />
      </div>
    </div>
  </Card>
</template>
