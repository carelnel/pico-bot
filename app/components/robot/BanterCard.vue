<script setup lang="ts">
import { LoaderCircle, MessagesSquare, Play, Square } from '@lucide/vue'

// Two robots chatting with each other: pick the other one, a subject if you like, and watch.
export interface BanterRobot { id: string; name: string; online: boolean; room: string | null; chat: { with: string; withName: string; title: string; line: number; lines: number } | null }
const props = defineProps<{ robot: BanterRobot; robots: BanterRobot[]; ai: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const others = computed(() => props.robots.filter((r) => r.id !== props.robot.id))
const wanted = ref('')
const other = computed(() => others.value.find((r) => r.id === wanted.value && r.online) ?? others.value.find((r) => r.online) ?? null)
const topic = ref('')
const topics = ['the weather', 'humans', 'cheese', 'the vacuum cleaner', 'going to space', 'who is cuter']
const busy = ref(false)
async function start() {
  if (!other.value) return
  busy.value = true
  const r = await api('/api/play/banter', { method: 'POST', body: { robot: props.robot.id, with: other.value.id, topic: topic.value.trim() } })
  busy.value = false
  if (r) useToast().good(props.ai ? 'They are thinking of something to say.' : 'Listen to them.')
  emit('changed')
}
async function stop() {
  await api('/api/play/banter', { method: 'POST', body: { robot: props.robot.id, stop: true } })
  useToast().good('They stop after this line.')
  emit('changed')
}
</script>

<template>
  <Card class="mb-6 gap-4 px-6">
    <div class="flex flex-wrap items-center gap-3">
      <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><MessagesSquare class="size-5" /></span>
      <div class="min-w-48 flex-1">
        <h2 class="text-lg font-extrabold">Let them talk to each other</h2>
        <p class="text-sm text-muted-foreground" aria-live="polite">
          <template v-if="robot.chat">{{ robot.name }} and {{ robot.chat.withName }}: {{ robot.chat.lines ? `line ${Math.max(1, robot.chat.line)} of ${robot.chat.lines}` : 'thinking of something to say' }}</template>
          <template v-else>Half a minute of nonsense between two robots, each in its own voice and character. “Talk to each other” does the same.</template>
        </p>
      </div>
      <Button v-if="robot.chat" variant="outline" size="sm" class="rounded-full" @click="stop"><Square /> Stop</Button>
    </div>
    <template v-if="!robot.chat">
      <p v-if="!others.length" class="rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">It takes two. <NuxtLink to="/virtual" class="font-semibold text-primary">Switch on the virtual robot</NuxtLink> in another window and {{ robot.name }} has somebody to talk to.</p>
      <template v-else>
        <div v-if="others.length > 1" class="flex flex-wrap items-center gap-1.5" role="group" :aria-label="`Who ${robot.name} talks to`">
          <span class="mr-1 text-sm font-bold">{{ robot.name }} and</span>
          <button v-for="r in others" :key="r.id" type="button" class="rounded-full border px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 sm:py-1" :class="other?.id === r.id ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'" :aria-pressed="other?.id === r.id" :disabled="!r.online" @click="wanted = r.id">{{ r.name }}{{ r.online ? '' : ' (off)' }}</button>
        </div>
        <div class="flex flex-wrap items-end gap-3">
          <Field label="About" hint="Leave it empty and they think of something themselves." class="min-w-56 flex-1">
            <div class="flex flex-wrap gap-1.5">
              <button v-for="t in topics" :key="t" type="button" class="rounded-full border px-3 py-1.5 text-xs font-bold transition-colors sm:py-1" :class="topic === t ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'" :aria-pressed="topic === t" @click="topic = topic === t ? '' : t">{{ t }}</button>
            </div>
            <Input v-model="topic" maxlength="120" placeholder="Anything else" aria-label="What they talk about" class="mt-2 max-w-sm" @keydown.enter="start" />
          </Field>
          <Button class="rounded-full" :disabled="busy || !robot.online || !other" @click="start"><LoaderCircle v-if="busy" class="animate-spin" /><Play v-else /> Start the chat</Button>
        </div>
        <p v-if="!other" class="text-xs text-muted-foreground">{{ others.length > 1 ? 'The others are' : `${others[0]!.name} is` }} switched off. The <NuxtLink to="/virtual" class="font-semibold text-primary">virtual robot</NuxtLink> counts too, while its window is open.</p>
      </template>
    </template>
  </Card>
</template>
