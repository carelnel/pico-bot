<script setup lang="ts">
import { Hand, Image, LoaderCircle, MessageCircle, Moon, Music, OctagonX, Send, Shirt, SkipForward, Smile, Sparkles, Square, Sun, Type, Volume1, Volume2, VolumeX } from '@lucide/vue'
import { allChestAnimations } from '~~/shared/chest'
import { expressions, gestures } from '~~/shared/face'
import { framesToHex, marqueeFrames } from '~~/shared/marquee'
import type { Command } from '~~/shared/protocol'
import type { Look } from '~~/shared/looks'
import { wears } from '~~/shared/looks'
import { usePictures } from '~/lib/pictures'

// A remote control for a phone: big buttons, one screen, nothing to configure.
const { settings } = useSettings()
const auth = useAuth()
const guest = useIsGuest()
const { robots, robot, robotId } = useCurrentRobot()
usePoll(useRobots().refresh, 2500)

// The robot itself, small and always in view: what it shows right now, and at once what you just
// sent, so a button far down the page is seen to do something.
const { view } = useRobotView()
const { today } = useToday()
const sent = reactive<{ expression?: string; chest?: string; gesture?: string | null; picture?: string }>({})
let sentTimer: ReturnType<typeof setTimeout> | undefined
function showSent(command: Command) {
  if (!robot.value?.online) return
  if (command.type === 'expression') Object.assign(sent, { expression: command.name, picture: undefined })
  else if (command.type === 'picture') sent.picture = command.on ? command.picture : undefined
  else if (command.type === 'chest') sent.chest = command.name
  else if (command.type === 'gesture') {
    sent.gesture = null
    nextTick(() => (sent.gesture = command.name))
  } else return
  clearTimeout(sentTimer)
  sentTimer = setTimeout(() => Object.assign(sent, { expression: undefined, chest: undefined, gesture: undefined, picture: undefined }), 5000)
}
onBeforeUnmount(() => clearTimeout(sentTimer))
const live = computed(() => {
  if (!robot.value) return null
  const v = view(robot.value)
  return { ...v, expression: sent.expression ?? v.expression, chest: sent.chest ?? v.chest, gesture: sent.gesture, clock: sent.expression ? null : v.clock, picture: sent.picture ?? (sent.expression ? null : v.picture), song: sent.expression ? null : v.song, thinking: !sent.expression && v.thinking }
})
const modeWords: Record<string, string> = { idle: 'Awake', listening: 'Listening', thinking: 'Thinking', speaking: 'Talking', sleeping: 'Asleep', clock: 'Resting', rescue: 'In rescue mode' }
const doing = computed(() => {
  const r = robot.value
  if (!r) return ''
  if (!r.online) return 'Offline: it catches up when it is back.'
  const sound = today.value?.robots.find((x) => x.id === r.id)?.sound
  const quiet = sound?.muted ? 'muted' : sound?.mode === 'dnd' ? 'do not disturb' : sound?.mode === 'visual' ? 'visual only' : sound?.mode === 'soft' ? 'soft voice' : ''
  return [modeWords[r.state.mode ?? 'idle'] ?? r.state.mode, quiet].filter(Boolean).join(' · ')
})

// Whole looks and pictures, kept on the Face & chest page.
const { looks, wear } = useLooks()
const { pictures } = usePictures()
const panels = computed(() => Boolean(robot.value?.capabilities?.panels))
const wearing = (l: Look) => Boolean(settings.value && wears(settings.value, l))
async function putOn(l: Look) {
  if (!robotId.value) return
  busy.value = l.name
  if (await wear(l, robotId.value)) useToast().good(robot.value?.online ? `${l.name}, coming up` : `${l.name}: it changes when it is back`)
  busy.value = ''
}

const busy = ref('')
async function send(command: Command, label: string) {
  if (!robotId.value) return
  busy.value = label
  const r = await api(`/api/robots/${robotId.value}/commands`, { method: 'POST', body: command })
  busy.value = ''
  if (r) {
    showSent(command)
    useToast().good(robot.value?.online ? label : `${label}: it does that when it is back`)
  }
}

// Typed as if you said it, or said into the phone: everything the robot understands by voice works here too.
const heard = ref('')
/** What it made of the words spoken into the phone. */
const spoken = ref('')
const { open: chatOpen } = useChatPanel()
const answer = ref('')
async function tell(text: string) {
  if (!robotId.value || !text.trim()) return
  busy.value = text
  const r = await api<{ say: string }>(`/api/robots/${robotId.value}/tell`, { method: 'POST', body: { text } })
  busy.value = ''
  if (r) {
    answer.value = r.say
    spoken.value = ''
  }
}
function answered(a: { heard: string; say: string }) {
  spoken.value = a.heard
  answer.value = a.say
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
const tricks = ['Tell me a joke', 'What\'s the weather?', ...(auth.value?.guest?.day === false ? [] : ['What\'s on today?']), 'Tell me a story', 'Ask me a riddle', 'Flip a coin', 'Breathe with me', 'Show me all your faces']
</script>

<template>
  <div class="mx-auto max-w-2xl">
    <PageHeader eyebrow="Everyday" title="Remote" :subtitle="guest ? 'Talk or type to the robot, make it talk, change its face.' : 'Your robot from your phone: talk or type to it, make it talk, change its face. Add this page to your home screen to keep it one tap away.'" />

    <EmptyState v-if="robots && !robots.length" title="No robot to steer yet">
      {{ guest ? 'Ask whoever gave you this link: the robot is gone from here.' : 'Once a robot is paired, this page is its remote: talk or type to it, change its face, wave its arms.' }}
      <template v-if="!guest" #action><Button as-child class="rounded-xl"><NuxtLink to="/robots/add">Add a robot</NuxtLink></Button></template>
    </EmptyState>
    <div v-else class="space-y-4">
      <div v-if="robot && live" class="sticky top-[4.25rem] z-20 flex items-center gap-3 rounded-2xl border bg-popover px-3 py-2 shadow-lg lg:top-3">
        <RobotPreview v-if="guest" :size="64" class="shrink-0" v-bind="live" />
        <NuxtLink v-else :to="`/robots/${robot.id}`" class="shrink-0" :aria-label="`Open ${robot.name}'s page`"><RobotPreview :size="64" v-bind="live" /></NuxtLink>
        <div class="min-w-0 flex-1" aria-live="polite">
          <p class="truncate font-extrabold">{{ robot.name }}</p>
          <p class="text-xs text-muted-foreground">{{ doing }}</p>
        </div>
        <Button variant="destructive" size="sm" class="rounded-xl" @click="stop"><OctagonX /> Stop</Button>
      </div>

      <Card class="gap-3 px-4 py-4">
        <p class="flex items-center gap-2 font-extrabold"><MessageCircle class="size-4 text-primary" /> Say something to it</p>
        <PhoneTalk v-if="robot" :key="robot.id" :robot-id="robot.id" :name="robot.name" :guest="guest" :disabled="!!busy" @listening="showSent({ type: 'expression', name: 'listening' })" @thinking="showSent({ type: 'expression', name: 'thinking' })" @answer="answered" />
        <form class="flex gap-2" @submit.prevent="ask">
          <Input v-model="heard" placeholder="Or type: set a timer for ten minutes" aria-label="Say something to it" enterkeyhint="send" />
          <Button type="submit" :disabled="!!busy || !heard.trim()" aria-label="Send"><LoaderCircle v-if="busy" class="animate-spin" /><Send v-else /></Button>
        </form>
        <div v-if="(answer || spoken) && !chatOpen" class="space-y-1 rounded-2xl bg-primary/8 px-3 py-2 text-sm" aria-live="polite">
          <p v-if="spoken" class="text-xs text-muted-foreground">You: “{{ spoken }}”</p>
          <p v-if="answer" class="italic">“{{ answer }}”</p>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <Button v-for="t in tricks" :key="t" variant="outline" size="sm" class="rounded-full" :disabled="!!busy" @click="tell(t)">{{ t }}</Button>
        </div>
        <template v-if="!guest && robot">
          <ChatToggle v-model="chatOpen" class="self-center" />
          <ChatHistory v-if="chatOpen" :robot-id="robot.id" :name="robot.name" box-class="max-h-[50dvh]" />
        </template>
      </Card>

      <AnnounceCard v-if="!guest" />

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

      <Card v-if="!guest && (looks?.length || (pictures?.length && panels))" class="gap-3 px-4 py-4">
        <template v-if="looks?.length">
          <p class="flex items-center gap-2 font-extrabold"><Shirt class="size-4 text-primary" /> Look</p>
          <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            <Button v-for="l in looks" :key="l.id" variant="outline" size="sm" class="justify-start rounded-xl px-2 max-sm:h-10" :disabled="!!busy" :aria-pressed="wearing(l)" :class="wearing(l) && 'border-primary bg-primary/10'" @click="putOn(l)">
              <span class="size-4 shrink-0 rounded-full border" :style="{ background: `linear-gradient(135deg, ${l.face.eyeColor} 50%, ${l.face.backgroundColor} 50%)` }" /> <span class="truncate">{{ l.name }}</span>
            </Button>
          </div>
        </template>
        <template v-if="pictures?.length && panels">
          <p class="flex items-center gap-2 pt-1 font-extrabold"><Image class="size-4 text-primary" /> Picture on its face</p>
          <div class="flex flex-wrap items-center gap-2">
            <button v-for="p in pictures" :key="p.id" type="button" class="size-14 overflow-hidden rounded-full border-2 transition-colors hover:border-primary" :title="p.name" :aria-label="`Show ${p.name}`" @click="send({ type: 'picture', on: true, picture: p.id, name: p.name }, p.name)"><PictureFace :id="p.id" :label="p.name" /></button>
            <Button variant="outline" size="sm" class="rounded-xl" @click="send({ type: 'picture', on: false }, 'Its eyes are back')">Take it away</Button>
          </div>
          <p class="text-xs text-muted-foreground">It stays until you take it away or touch the robot.</p>
        </template>
      </Card>

      <Card class="gap-3 px-4 py-4">
        <p class="flex items-center gap-2 font-extrabold"><Smile class="size-4 text-primary" /> Face</p>
        <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          <Button v-for="e in expressions" :key="e.key" variant="outline" size="sm" class="rounded-xl px-1 text-xs max-sm:h-10" @click="send({ type: 'expression', name: e.key, seconds: 8 }, e.label)"><span class="text-base leading-none">{{ e.emoji }}</span> {{ e.label }}</Button>
        </div>
        <p class="pt-1 font-extrabold">Chest</p>
        <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          <Button v-for="a in drawings" :key="a.key" variant="outline" size="sm" class="rounded-xl px-1 text-xs leading-tight whitespace-normal max-sm:h-10" @click="send({ type: 'chest', name: a.key, seconds: 12 }, a.label)">{{ a.label }}</Button>
        </div>
        <template v-if="gestures.length">
          <p class="flex items-center gap-2 pt-1 font-extrabold"><Hand class="size-4 text-primary" /> Arms <span class="text-xs font-normal text-muted-foreground">if the servos are fitted</span></p>
          <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            <Button v-for="g in gestures.filter((x) => x.key !== 'none')" :key="g.key" variant="outline" size="sm" class="rounded-xl px-1 text-xs max-sm:h-10" @click="send({ type: 'gesture', name: g.key }, g.label)">{{ g.label }}</Button>
          </div>
        </template>
      </Card>
    </div>
  </div>
</template>
