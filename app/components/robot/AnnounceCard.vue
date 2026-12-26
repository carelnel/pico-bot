<script setup lang="ts">
import { BellRing, EyeOff, LoaderCircle, Megaphone, MoonStar, PowerOff, Send, Volume2 } from '@lucide/vue'

// A message for a room, one robot or the whole house. Afterwards it says what became of it on each.
type Told = 'said' | 'shown' | 'held' | 'off' | 'dropped'
interface ToldRobot { id: string; name: string; room: string | null; how: Told }

const { robots: all } = useRobots()
/** The robot in the browser counts while its window is open. */
const robots = computed(() => (all.value ?? []).filter((r) => !r.virtual || r.online))
const rooms = computed(() => [...new Set(robots.value.map((r) => r.room).filter((r): r is string => Boolean(r)))].sort((a, b) => a.localeCompare(b)))
const to = ref<{ kind: 'everyone' | 'room' | 'robot'; id: string }>({ kind: 'everyone', id: '' })
const choices = computed(() => [
  { kind: 'everyone' as const, id: '', label: 'Everyone' },
  ...rooms.value.map((r) => ({ kind: 'room' as const, id: r, label: r })),
  // A robot that has its room to itself is that room: one chip for the two of them.
  ...robots.value.filter((r) => !r.room || robots.value.filter((x) => x.room === r.room).length > 1).map((r) => ({ kind: 'robot' as const, id: r.id, label: r.name })),
])
const picked = (c: { kind: string; id: string }) => c.kind === to.value.kind && c.id === to.value.id
watch(choices, (list) => { if (!list.some(picked)) to.value = { kind: 'everyone', id: '' } })

const text = ref('')
const sending = ref(false)
const told = ref<ToldRobot[]>([])
const quick = ['Dinner is ready', 'Time to go', 'Come here, please', 'Good night']
async function send(words = text.value) {
  if (!words.trim() || sending.value) return
  sending.value = true
  const r = await api<{ told: ToldRobot[] }>('/api/announce', { method: 'POST', body: { text: words.trim(), ...(to.value.kind === 'room' ? { rooms: [to.value.id] } : to.value.kind === 'robot' ? { robots: [to.value.id] } : {}) } })
  sending.value = false
  if (!r) return
  told.value = r.told
  if (words === text.value) text.value = ''
}
const how: Record<Told, { label: string; icon: unknown; good: boolean }> = {
  said: { label: 'says it', icon: Volume2, good: true },
  shown: { label: 'shows it, without a sound', icon: BellRing, good: true },
  held: { label: 'keeps it for later: do not disturb, or a demo', icon: MoonStar, good: false },
  off: { label: 'is switched off, and tells it when it is back', icon: PowerOff, good: false },
  dropped: { label: 'leaves it out: messages are switched off for it', icon: EyeOff, good: false },
}
</script>

<template>
  <Card v-if="robots.length > 1" class="gap-3 px-4 py-4">
    <p class="flex items-center gap-2 font-extrabold"><Megaphone class="size-4 text-primary" /> Announce</p>
    <div class="flex flex-wrap gap-1.5" role="group" aria-label="Who hears it">
      <button v-for="c in choices" :key="`${c.kind}:${c.id}`" type="button" class="rounded-full border px-3 py-1.5 text-xs font-bold transition-colors sm:py-1" :class="picked(c) ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'" :aria-pressed="picked(c)" @click="to = { kind: c.kind, id: c.id }">{{ c.label }}</button>
    </div>
    <form class="flex gap-2" @submit.prevent="send()">
      <Input v-model="text" maxlength="300" placeholder="Dinner is ready" aria-label="The message" enterkeyhint="send" />
      <Button type="submit" :disabled="sending || !text.trim()" aria-label="Announce it"><LoaderCircle v-if="sending" class="animate-spin" /><Send v-else /></Button>
    </form>
    <div class="flex flex-wrap gap-1.5">
      <Button v-for="q in quick" :key="q" variant="outline" size="sm" class="rounded-full" :disabled="sending" @click="send(q)">{{ q }}</Button>
    </div>
    <ul v-if="told.length" class="space-y-1 rounded-2xl bg-primary/8 px-3 py-2 text-sm" aria-live="polite">
      <li v-for="t in told" :key="t.id" class="flex items-center gap-2"><component :is="how[t.how].icon" class="size-4 shrink-0" :class="how[t.how].good ? 'text-good' : 'text-muted-foreground'" /> <span><b>{{ t.name }}</b> {{ how[t.how].label }}.</span></li>
    </ul>
    <p class="text-xs text-muted-foreground">Out loud: “tell the kitchen that dinner is ready”. Each robot follows its own sound settings, so one on do not disturb stays quiet.</p>
  </Card>
</template>
