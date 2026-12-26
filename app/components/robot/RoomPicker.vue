<script setup lang="ts">
import { DoorOpen, Plus } from '@lucide/vue'
import { commonRooms, MAX_ROOM } from '~~/shared/rooms'
import type { RobotSummary } from '~~/shared/protocol'

// Which room a robot stands in: the rooms you already have first, then the usual ones, then a name
// of your own. Closed it is one small chip.
const props = defineProps<{ robotId: string; name: string; room?: string | null }>()
const emit = defineEmits<{ changed: [room: string | null] }>()
const { robots, refresh } = useRobots()
const open = ref(false)
const typing = ref(false)
const own = ref('')
const saving = ref(false)
const mine = ref<string | null>(props.room ?? null)
watch(() => props.room, (r) => (mine.value = r ?? null))

const choices = computed(() => {
  const used = [...new Set((robots.value ?? []).map((r) => r.room).filter((r): r is string => Boolean(r)))].sort((a, b) => a.localeCompare(b))
  return [...used, ...commonRooms.filter((c) => !used.some((u) => u.toLowerCase() === c.toLowerCase()))]
})
async function pick(room: string | null) {
  saving.value = true
  const r = await api<RobotSummary>(`/api/robots/${props.robotId}`, { method: 'PATCH', body: { room } })
  saving.value = false
  if (!r) return
  mine.value = r.room ?? null
  open.value = false
  typing.value = false
  own.value = ''
  await refresh()
  emit('changed', mine.value)
  useToast().good(r.room ? `${props.name} is in this room now: ${r.room}.` : `${props.name} has no room any more.`)
}
function ownName() {
  typing.value = true
  nextTick(() => document.getElementById(`room-${props.robotId}`)?.focus())
}
</script>

<template>
  <div>
    <button type="button" class="inline-flex items-center gap-1.5 rounded-full border bg-background/60 px-3 py-1 text-xs font-bold transition-colors hover:border-primary/60 hover:text-primary" :aria-expanded="open" :aria-label="mine ? `${name} is in: ${mine}. Change the room` : `Give ${name} a room`" @click="open = !open">
      <DoorOpen class="size-3.5" /> {{ mine ?? 'Give it a room' }}
    </button>
    <div v-if="open" class="mt-2 rounded-2xl border bg-background/70 p-3 text-left">
      <p class="mb-2 text-xs text-muted-foreground">Then you can say “tell the kitchen that dinner is ready” or “mute the bedroom”.</p>
      <div class="flex flex-wrap gap-1.5" role="group" :aria-label="`Room for ${name}`">
        <button
          v-for="c in choices"
          :key="c"
          type="button"
          class="rounded-full border px-3 py-1.5 text-xs font-bold transition-colors sm:py-1"
          :class="c === mine ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'"
          :aria-pressed="c === mine"
          :disabled="saving"
          @click="pick(c)"
        >
          {{ c }}
        </button>
        <button v-if="!typing" type="button" class="inline-flex items-center gap-1 rounded-full border border-dashed px-3 py-1.5 text-xs font-bold text-muted-foreground hover:border-primary/50 hover:text-primary sm:py-1" @click="ownName"><Plus class="size-3" /> Another name</button>
        <button v-if="mine" type="button" class="rounded-full px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground sm:py-1" :disabled="saving" @click="pick(null)">No room</button>
      </div>
      <form v-if="typing" class="mt-2 flex gap-2" @submit.prevent="own.trim() && pick(own)">
        <Input :id="`room-${robotId}`" v-model="own" :maxlength="MAX_ROOM" placeholder="Upstairs" aria-label="The room's name" class="h-9" />
        <Button type="submit" size="sm" class="h-9" :disabled="!own.trim() || saving">Save</Button>
      </form>
    </div>
  </div>
</template>
