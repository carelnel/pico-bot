<script setup lang="ts">
import { Hand, LoaderCircle, MessageCircle, Moon, Music, OctagonX, Send, SkipForward, Smile, Sparkles, Square, Sun, Type, Volume1, Volume2, VolumeX } from '@lucide/vue'
import { allChestAnimations } from '~~/shared/chest'
import { expressions, gestures } from '~~/shared/face'
import { framesToHex, marqueeFrames } from '~~/shared/marquee'
import type { Command, RobotSummary } from '~~/shared/protocol'

// A remote control for a phone: big buttons, one screen, nothing to configure.
const { settings } = useSettings()
const robots = ref<RobotSummary[]>([])
const robotId = ref('')
async function load() {
  robots.value = ((await api<RobotSummary[]>('/api/robots')) ?? []).filter((r) => r.status === 'paired')
  if (!robots.value.some((r) => r.id === robotId.value)) robotId.value = (robots.value.find((r) => r.online) ?? robots.value[0])?.id ?? ''
}
usePoll(load, 6000)
onMounted(load)
const robot = computed(() => robots.value.find((r) => r.id === robotId.value))

const busy = ref('')
async function send(command: Command, label: string) {
  if (!robotId.value) return
  busy.value = label
  const r = await api(`/api/robots/${robotId.value}/commands`, { method: 'POST', body: command })
  busy.value = ''
  if (r) useToast().good(label)
}

// Typed as if you said it: everything the robot understands by voice works here too.
const heard = ref('')
const answer = ref('')
async function tell(text: string) {
  if (!robotId.value || !text.trim()) return
  busy.value = text
  const r = await api<{ say: string }>(`/api/robots/${robotId.value}/tell`, { method: 'POST', body: { text } })
  busy.value = ''
  if (r) answer.value = r.say
}
async function ask() {
  const text = heard.value
  heard.value = ''
  await tell(text)
}

const words = ref('')
async function sayIt() {
  if (!words.value.trim()) return
  await send({ type: 'say', text: words.value.trim() }, 'Saying it')
  words.value = ''
}
const chestWords = ref('')
async function scroll() {
  const text = chestWords.value.trim()
  if (!text) return
  await send({ type: 'matrix', frames: framesToHex(marqueeFrames(text).slice(0, 400)), ms: 75, loops: 2, label: `"${text.slice(0, 40)}"` }, 'On its chest')
  chestWords.value = ''
}
async function stop() {
  if (!robotId.value) return
  await api(`/api/robots/${robotId.value}/stop`, { method: 'POST' })
  useToast().good('Stopped')
}

const drawings = computed(() => allChestAnimations(settings.value?.chest.custom ?? []).filter((a) => !['off', 'startup', 'listening', 'speaking', 'thinking'].includes(a.key)))
const quick = [
  { label: 'Quieter', say: 'volume down', icon: Volume1 },
  { label: 'Louder', say: 'volume up', icon: Volume2 },
  { label: 'Mute', say: 'mute', icon: VolumeX },
  { label: 'Unmute', say: 'unmute', icon: Volume2 },
  { label: 'Sleep', say: 'go to sleep', icon: Moon },
  { label: 'Wake up', say: 'wake up', icon: Sun },
  { label: 'Music', say: 'play some music', icon: Music },
  { label: 'Next song', say: 'next song', icon: SkipForward },
  { label: 'Stop music', say: 'stop the music', icon: Square },
]
const tricks = ['Tell me a joke', 'What\'s the weather?', 'What\'s on today?', 'Tell me a story', 'Ask me a riddle', 'Flip a coin', 'Breathe with me', 'Show me all your faces']
</script>

<template>
  <div class="mx-auto max-w-2xl">
    <PageHeader eyebrow="Everyday" title="Remote" subtitle="Your robot from your phone: type to it, make it talk, change its face. Add this page to your home screen to keep it one tap away.">
      <Button v-if="robots.length" variant="destructive" size="lg" class="rounded-xl" :disabled="!robot" @click="stop"><OctagonX /> Stop</Button>
    </PageHeader>

    <EmptyState v-if="!robots.length" title="No robot to steer yet">
      Once a robot is paired, this page is its remote: type to it, change its face, wave its arms.
      <template #action><Button as-child class="rounded-xl"><NuxtLink to="/robots/add">Add a robot</NuxtLink></Button></template>
    </EmptyState>
    <div v-else class="space-y-4">
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="r in robots"
          :key="r.id"
          type="button"
          class="flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-bold transition"
          :class="r.id === robotId ? 'border-primary bg-primary/15 text-primary' : 'bg-background/40 text-muted-foreground'"
          @click="robotId = r.id"
        >
          <span class="size-2 rounded-full" :class="r.online ? 'bg-emerald-400' : 'bg-muted-foreground/40'" /> {{ r.name }}
        </button>
        <p v-if="robot && !robot.online" class="text-sm text-muted-foreground">Offline: it catches up when it is back.</p>
      </div>

      <Card class="gap-3 px-4 py-4">
        <p class="flex items-center gap-2 font-extrabold"><MessageCircle class="size-4 text-primary" /> Say something to it</p>
        <form class="flex gap-2" @submit.prevent="ask">
          <Input v-model="heard" placeholder="Set a timer for ten minutes" aria-label="Say something to it" enterkeyhint="send" />
          <Button type="submit" :disabled="!!busy || !heard.trim()" aria-label="Send"><LoaderCircle v-if="busy" class="animate-spin" /><Send v-else /></Button>
        </form>
        <p v-if="answer" class="rounded-2xl bg-primary/8 px-3 py-2 text-sm italic">“{{ answer }}”</p>
        <div class="flex flex-wrap gap-1.5">
          <Button v-for="t in tricks" :key="t" variant="outline" size="sm" class="rounded-full" :disabled="!!busy" @click="tell(t)">{{ t }}</Button>
        </div>
      </Card>

      <div class="grid grid-cols-3 gap-2">
        <Button v-for="q in quick" :key="q.label" variant="outline" class="h-16 flex-col gap-1 rounded-2xl text-xs font-bold" :disabled="!!busy" @click="tell(q.say)">
          <component :is="q.icon" class="size-5" /> {{ q.label }}
        </Button>
      </div>

      <Card class="gap-3 px-4 py-4">
        <p class="flex items-center gap-2 font-extrabold"><Sparkles class="size-4 text-primary" /> Make it say</p>
        <form class="flex gap-2" @submit.prevent="sayIt">
          <Input v-model="words" maxlength="300" placeholder="Dinner is ready!" aria-label="Words for it to say" enterkeyhint="send" />
          <Button type="submit" :disabled="!!busy || !words.trim()" aria-label="Say it"><Send /></Button>
        </form>
        <p class="flex items-center gap-2 pt-1 font-extrabold"><Type class="size-4 text-primary" /> Words across its chest</p>
        <form class="flex gap-2" @submit.prevent="scroll">
          <Input v-model="chestWords" maxlength="60" placeholder="Back in 5 minutes" aria-label="Words to scroll across its chest" enterkeyhint="send" />
          <Button type="submit" :disabled="!!busy || !chestWords.trim()" aria-label="Show it"><Send /></Button>
        </form>
        <p class="text-xs text-muted-foreground">Silent: the words run across the 8×8 lights twice.</p>
      </Card>

      <Card class="gap-3 px-4 py-4">
        <p class="flex items-center gap-2 font-extrabold"><Smile class="size-4 text-primary" /> Face</p>
        <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          <Button v-for="e in expressions" :key="e.key" variant="outline" size="sm" class="rounded-xl px-1 text-xs" @click="send({ type: 'expression', name: e.key, seconds: 8 }, e.label)"><span class="text-base leading-none">{{ e.emoji }}</span> {{ e.label }}</Button>
        </div>
        <p class="pt-1 font-extrabold">Chest</p>
        <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          <Button v-for="a in drawings" :key="a.key" variant="outline" size="sm" class="truncate rounded-xl px-1 text-xs" @click="send({ type: 'chest', name: a.key, seconds: 12 }, a.label)">{{ a.label }}</Button>
        </div>
        <template v-if="gestures.length">
          <p class="flex items-center gap-2 pt-1 font-extrabold"><Hand class="size-4 text-primary" /> Arms <span class="text-xs font-normal text-muted-foreground">if the servos are fitted</span></p>
          <div class="grid grid-cols-4 gap-1.5">
            <Button v-for="g in gestures.filter((x) => x.key !== 'none')" :key="g.key" variant="outline" size="sm" class="rounded-xl px-1 text-xs" @click="send({ type: 'gesture', name: g.key }, g.label)">{{ g.label }}</Button>
          </div>
        </template>
      </Card>
    </div>
  </div>
</template>
