<script setup lang="ts">
import { AudioLines, CircleAlert, CircleCheck, DoorOpen, ExternalLink, FastForward, Keyboard, LoaderCircle, Lock, MessagesSquare, Mic, MicOff, Minus, MonitorPlay, Music, Plus, Power, Puzzle, ScrollText, Send, SlidersHorizontal, Sparkles, Square, UserRound, UserRoundX, Volume2, VolumeX, X } from '@lucide/vue'
import { buttonKeys, buttonLabels, slotLabel } from '~~/shared/buttons'
import type { ButtonKey } from '~~/shared/buttons'
import { useElementSize, useEventListener } from '@vueuse/core'
import type { VirtualParts } from '~/lib/virtual/engine'

const v = useVirtualRobot()
const { robots: paired } = useRobots()
const me = computed(() => paired.value?.find((r) => r.virtual) ?? null)
const { view, parts, quick, status, mic, on } = v
useSettings()
// Its own settings, whichever robot is picked in the menu; a link to a settings page picks this one.
const settings = computed(() => settingsOf(status.value?.robot?.id ?? null))
const its = (path: string) => (status.value?.robot ? `${path}?robot=${status.value.robot.id}` : path)

// Everything that was said, beside it (or in place of the last two bubbles on a phone).
const { open: chatOpen, beside: chatBeside } = useChatPanel()

onMounted(v.refresh)
usePoll(v.refresh, 15_000)

const modeWords: Record<string, string> = { idle: 'Awake', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', sleeping: 'Asleep', clock: 'Resting', show: 'Playing its show' }
const state = computed(() => {
  if (view.link === 'elsewhere') return { text: 'Running in another window', tone: 'warn' }
  if (view.link === 'removed') return { text: 'It was removed', tone: 'warn' }
  if (view.power === 'off') return { text: 'Switched off', tone: 'off' }
  if (view.power === 'starting') return { text: 'Starting up', tone: 'good' }
  if (view.link === 'lost') return { text: 'Can\'t reach the server', tone: 'warn' }
  return { text: modeWords[view.mode] ?? view.mode, tone: 'good' }
})
const tones: Record<string, string> = { good: 'bg-good/15 text-good', warn: 'bg-warn/20 text-warn-text', off: 'bg-muted text-muted-foreground' }

// It stays in view beside the cards. On a screen it is too tall for, its lower end stays, where you talk to it.
const column = useTemplateRef<HTMLElement>('column')
const { height: columnHeight } = useElementSize(column, undefined, { box: 'border-box' })

// The picture is as big as the card allows.
const stage = ref<HTMLElement | null>(null)
const size = ref(320)
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(() => (size.value = Math.round(Math.max(200, Math.min(380, (stage.value?.clientWidth ?? 320) - 32)))))
  if (stage.value) observer.observe(stage.value)
})
onBeforeUnmount(() => observer?.disconnect())

// The talk button: hold it while you speak (like the button on the board), or click once and talk.
let downAt = 0
function talkPress() {
  downAt = Date.now()
  v.talkDown()
}
function talkRelease() {
  if (!downAt) return
  // A quick click leaves it listening for the usual few seconds; a hold ends when you let go.
  if (Date.now() - downAt > 400) v.talkUp()
  downAt = 0
}
const talkLabel = computed(() => {
  if (view.recording) return view.talking ? 'Your turn…' : 'Listening… click when done'
  if (view.typeNow) return 'Waiting for you to type'
  if (view.mode === 'speaking') return 'Interrupt'
  return mic.value === 'ok' ? 'Talk' : 'Talk (by typing)'
})

const words = ref('')
const typeBox = ref<{ $el?: HTMLElement } | null>(null)
function send(text = words.value) {
  if (!text.trim()) return
  v.type(text)
  words.value = ''
}
// It is listening and this page has no microphone: the cursor goes where the answer is typed.
watch(() => view.typeNow > 0, (now) => now && nextTick(() => (typeBox.value?.$el as HTMLInputElement | undefined)?.focus()))
const tricks = ['What can you do?', 'Set a timer for one minute', 'What\'s the weather?', 'Show me all your faces', 'Tell me a joke', 'Count down from ten', 'Draw a heart', 'Go to sleep']

// Parts.
const chestKinds: { value: VirtualParts['chest']; label: string }[] = [{ value: 'max7219', label: 'Red (MAX7219)' }, { value: 'ws2812', label: 'Colour (WS2812)' }, { value: 'none', label: 'None' }]
const chestKind = computed({ get: () => parts.chest, set: (chest) => v.setParts({ chest }) })
const partRows: { key: 'audio' | 'arms' | 'touch' | 'presence' | 'knob' | 'buttons'; label: string; hint: string }[] = [
  { key: 'audio', label: 'Speaker and microphone', hint: 'Without them it shows what it would say, and can\'t be talked to.' },
  { key: 'arms', label: 'Arms (two servos)', hint: 'Waves, flaps and cheers.' },
  { key: 'touch', label: 'Touch on its head', hint: 'Click its face to pat it; hold to make it listen.' },
  { key: 'presence', label: 'Presence sensor', hint: 'It knows when you walk in and when the room is empty.' },
  { key: 'knob', label: 'Volume knob', hint: 'Turn for volume, push to mute.' },
  { key: 'buttons', label: 'Touch buttons', hint: 'Three on its base: tap, double tap, triple tap or hold.' },
]

// The three touch buttons. The finger may lift anywhere on the page.
const pressed = ref<ButtonKey | null>(null)
function buttonDown(name: ButtonKey) {
  pressed.value = name
  v.buttonDown(name)
}
function buttonUp() {
  if (pressed.value) v.buttonUp(pressed.value)
  pressed.value = null
}
useEventListener('pointerup', buttonUp)
useEventListener('pointercancel', buttonUp)
useEventListener('blur', buttonUp)
onBeforeUnmount(buttonUp)
const tapDoes = (name: ButtonKey) => (settings.value ? slotLabel(settings.value.buttons[name].tap, settings.value.own.commands) : '')

// The microphone, and the secure address that makes it possible.
const here = ref({ origin: '', host: '', secure: true })
onMounted(() => (here.value = { origin: location.origin, host: location.hostname, secure: window.isSecureContext }))
const secureUrl = computed(() => (status.value ? `https://${here.value.host}:${status.value.secure.port}/virtual` : ''))
const switching = ref(false)
async function secure(to: boolean) {
  switching.value = true
  const s = await v.setSecure(to)
  switching.value = false
  if (s?.problem) useToast().bad(s.problem)
  else if (s && to) useToast().good('The secure address is on.')
}
const checking = ref(false)
async function checkMic() {
  checking.value = true
  if (await v.askForMic()) useToast().good('The microphone works.')
  checking.value = false
}
const selectAll = (e: Event) => (e.target as HTMLInputElement).select()

async function switchOn() {
  await v.switchOn()
}
const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
const logIcon: Record<string, string> = { in: '←', out: '→', note: '•', heard: '“', said: '”' }
const logWords: Record<string, string> = { in: 'The server asked', out: 'It reported', note: 'Note', heard: 'It heard', said: 'It said' }
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <PageHeader title="Virtual robot" subtitle="Your robot, in this browser tab. It is paired with this server like a real one, so everything you set up in the portal can be tried before the parts arrive.">
      <Button v-if="on" variant="secondary" size="lg" class="rounded-xl" @click="v.switchOff"><Power /> Switch it off</Button>
      <Button v-else size="lg" class="rounded-xl" :disabled="v.starting.value" @click="switchOn"><LoaderCircle v-if="v.starting.value" class="animate-spin" /><Power v-else /> Switch it on</Button>
    </PageHeader>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <!-- The robot -->
      <div ref="column" class="space-y-4 lg:sticky lg:self-start" :style="{ top: `min(1.5rem, calc(100dvh - ${Math.ceil(columnHeight)}px - 1.5rem))` }">
        <Card class="gap-4 overflow-hidden px-4 py-5">
          <div class="flex items-center justify-between gap-2 px-1">
            <span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" :class="tones[state.tone]" role="status">
              <span class="size-2 rounded-full bg-current" /> {{ state.text }}
            </span>
            <span class="flex items-center gap-2 text-xs text-muted-foreground">
              <span v-if="view.music" class="flex items-center gap-1"><Music class="size-3.5" /> {{ view.music }}</span>
              <span v-if="on" class="flex items-center gap-1" :title="view.muted ? 'Muted' : `Volume ${view.volume}%`"><component :is="view.muted ? VolumeX : Volume2" class="size-3.5" /> {{ view.muted ? 'Muted' : `${view.volume}%` }}</span>
            </span>
          </div>

          <div ref="stage" class="relative flex justify-center rounded-3xl bg-gradient-to-b from-primary/10 via-transparent to-muted/60 py-4">
            <VirtualStage :size="size" />
            <div v-if="!on" class="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-3xl bg-background/55 p-6 text-center backdrop-blur-[2px]">
              <template v-if="view.link === 'elsewhere'">
                <p class="max-w-xs text-sm font-semibold text-pretty">It is running in another window or on another device now. A robot has one body at a time.</p>
                <Button class="rounded-xl" @click="switchOn"><Power /> Run it here instead</Button>
              </template>
              <template v-else-if="view.link === 'removed'">
                <p class="max-w-xs text-sm font-semibold text-pretty">This virtual robot was removed from the portal.</p>
                <Button class="rounded-xl" @click="switchOn"><Power /> Make a new one</Button>
              </template>
              <Button v-else size="lg" class="rounded-2xl shadow-lg" :disabled="v.starting.value" @click="switchOn"><Power /> Switch it on</Button>
            </div>
          </div>

          <!-- The touch buttons on its base -->
          <div v-if="on && parts.buttons" class="grid grid-cols-3 gap-2" role="group" aria-label="The touch buttons on its base">
            <button
              v-for="b in buttonKeys"
              :key="b"
              type="button"
              class="flex min-w-0 touch-none flex-col items-center gap-1 rounded-2xl border px-2 py-2.5 text-center transition select-none [-webkit-touch-callout:none]"
              :class="pressed === b ? 'scale-95 border-primary bg-primary/15' : 'bg-background/40 hover:border-primary/50'"
              :disabled="view.power !== 'on'"
              :aria-label="`${buttonLabels[b]} button. Tap: ${tapDoes(b)}`"
              @pointerdown="buttonDown(b)"
              @contextmenu.prevent
              @keydown.enter.prevent="!$event.repeat && buttonDown(b)"
              @keydown.space.prevent="!$event.repeat && buttonDown(b)"
              @keyup.enter="buttonUp"
              @keyup.space="buttonUp"
            >
              <span class="size-4 rounded-full border-2 border-primary" :class="pressed === b && 'bg-primary'" />
              <span class="text-xs font-bold">{{ buttonLabels[b] }}</span>
              <span class="w-full truncate text-[11px] text-muted-foreground">{{ tapDoes(b) }}</span>
            </button>
          </div>

          <!-- What was said -->
          <ChatHistory v-if="me && chatOpen && !chatBeside" :robot-id="me.id" :name="me.name" :live="view" box-class="max-h-[45dvh]" />
          <div v-else class="min-h-[3.25rem] space-y-1.5 px-1" aria-live="polite">
            <p v-if="view.heard" class="ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-md bg-muted px-3 py-1.5 text-sm">{{ view.heard }}</p>
            <VirtualCaption v-if="view.saying" :text="view.saying" :at="view.sayingAt" class="max-h-40 w-fit max-w-[90%] rounded-2xl rounded-bl-md bg-primary/12 px-3 py-1.5 text-sm font-medium" />
            <p v-if="on && !view.heard && !view.saying" class="py-1.5 text-center text-sm text-muted-foreground">{{ parts.touch ? 'Click its face to pat it. ' : '' }}{{ parts.audio ? (mic === 'ok' ? 'Hold Talk and speak, or type below.' : 'Type below to talk to it.') : 'Without a speaker and microphone it only shows things.' }}</p>
          </div>

          <div v-if="me" class="flex justify-center"><ChatToggle v-model="chatOpen" /></div>

          <RoomPicker v-if="on && me" :robot-id="me.id" :name="me.name" :room="me.room" class="px-1" />

          <!-- Talking to it -->
          <div class="space-y-2.5">
            <div class="flex gap-2">
              <Button
                size="lg"
                class="h-12 min-w-0 flex-1 shrink rounded-2xl px-3 text-base select-none"
                :variant="view.recording || view.mode === 'speaking' ? 'destructive' : 'default'"
                :disabled="view.power !== 'on' || !parts.audio"
                :aria-pressed="view.recording"
                @pointerdown="talkPress"
                @pointerup="talkRelease"
                @pointerleave="talkRelease"
                @keydown.enter.prevent="v.talkClick"
                @keydown.space.prevent="v.talkClick"
              >
                <component :is="view.recording || view.mode === 'speaking' ? Square : mic === 'ok' ? Mic : Keyboard" class="size-5" /> <span class="truncate">{{ talkLabel }}</span>
              </Button>
              <Button
                size="lg"
                class="h-12 rounded-2xl px-4"
                :variant="view.talking ? 'destructive' : 'secondary'"
                :disabled="view.power !== 'on' || !parts.audio"
                :aria-pressed="view.talking"
                :aria-label="view.talking ? 'End the conversation' : 'Have a conversation'"
                title="It keeps listening after every answer, until you say nothing. Double-clicking Talk does the same."
                @click="v.conversation"
              >
                <component :is="view.talking ? X : MessagesSquare" class="size-5" /> {{ view.talking ? 'End' : 'Chat' }}
              </Button>
            </div>
            <div v-if="view.recording" class="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div class="h-full rounded-full bg-primary transition-[width] duration-100" :style="{ width: `${Math.min(100, Math.round(view.micLevel * 400))}%` }" />
            </div>
            <form class="flex gap-2" @submit.prevent="send()">
              <Input ref="typeBox" v-model="words" :placeholder="view.typeNow ? `It is listening: type your answer (${view.typeNow} s)` : 'Type what you would say to it'" aria-label="Type what you would say to it" enterkeyhint="send" :disabled="view.power !== 'on' || !parts.audio" :class="view.typeNow ? 'ring-2 ring-primary' : ''" />
              <Button type="submit" variant="secondary" :disabled="view.power !== 'on' || !words.trim() || !parts.audio" aria-label="Send"><Send /></Button>
            </form>
            <p v-if="v.soundLocked.value" class="flex items-center gap-1.5 text-xs font-semibold text-warn-text"><VolumeX class="size-3.5" /> The browser holds sound back after a reload: click anywhere to give it its voice.</p>
          </div>

          <!-- Sensor and knob, when fitted -->
          <div v-if="on && (parts.presence || parts.knob)" class="flex flex-wrap items-center gap-2 border-t pt-3">
            <Button v-if="parts.presence" variant="outline" size="sm" class="rounded-full" :aria-pressed="view.present" @click="v.setPresent(!view.present)">
              <component :is="view.present ? UserRound : UserRoundX" /> {{ view.present ? 'You are here: leave the room' : 'Room is empty: walk in' }}
            </Button>
            <span v-if="parts.knob" class="ml-auto inline-flex items-center gap-1 rounded-full border p-0.5" role="group" aria-label="Volume knob">
              <Button variant="ghost" size="sm" class="size-8 rounded-full p-0" aria-label="Turn the knob down" @click="v.knob(-1)"><Minus /></Button>
              <Button variant="ghost" size="sm" class="rounded-full px-2 text-xs" aria-label="Push the knob (mute)" @click="v.knob('press')"><component :is="view.muted ? VolumeX : Volume2" /> Push</Button>
              <Button variant="ghost" size="sm" class="size-8 rounded-full p-0" aria-label="Turn the knob up" @click="v.knob(1)"><Plus /></Button>
            </span>
          </div>
        </Card>

        <p v-if="status?.robot" class="px-2 text-sm text-pretty text-muted-foreground">
          It shows up in the portal as <NuxtLink :to="`/robots/${status.robot.id}`" class="font-semibold text-primary">{{ status.robot.name }}</NuxtLink>: its overview has the buttons for its arms and things to say, and Remote those for its faces.
          It is online while this tab is open, and follows you around the portal in a corner.
        </p>
      </div>

      <div class="min-w-0 space-y-6">
        <ChatCard v-if="me && chatOpen && chatBeside" :robot-id="me.id" :name="me.name" :live="view" @close="chatOpen = false" />

        <!-- Things to try -->
        <Card class="gap-4 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Sparkles class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">Things to try</h2>
              <p class="text-sm text-muted-foreground">Say them, or click one to send it as if you had.</p>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <Button v-for="t in tricks" :key="t" variant="outline" size="sm" class="rounded-full" :disabled="view.power !== 'on' || !parts.audio" @click="send(t)">{{ t }}</Button>
          </div>
          <ul class="grid gap-x-6 gap-y-1.5 text-sm text-muted-foreground sm:grid-cols-2">
            <li>Change its eyes or chest on <NuxtLink :to="its('/studio')" class="font-semibold text-primary">Face &amp; chest</NuxtLink>: it changes in the corner as you save.</li>
            <li>Pick a voice and a robot effect on <NuxtLink :to="its('/voice')" class="font-semibold text-primary">Voice</NuxtLink>, then ask it something.</li>
            <li>Set a reminder on <NuxtLink to="/today" class="font-semibold text-primary">Today</NuxtLink> and wait for it to speak up.</li>
            <li>Let it fidget: <NuxtLink :to="its('/quirks')" class="font-semibold text-primary">Quirks &amp; habits</NuxtLink> has a "try it" for each one.</li>
          </ul>
          <Field inline label="Rest sooner" hint="Minutes count as seconds, so you can watch it show its clock and doze off without the wait.">
            <Switch v-model="quick" aria-label="Rest sooner" />
          </Field>
        </Card>

        <!-- Microphone -->
        <Card class="gap-4 px-6">
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div class="flex min-w-56 flex-1 items-center gap-3">
              <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><component :is="mic === 'ok' ? Mic : MicOff" class="size-5" /></span>
              <div>
                <h2 class="text-lg font-extrabold">Microphone</h2>
                <p class="text-sm text-muted-foreground">Talk to it through this computer's microphone; it answers through your speakers.</p>
              </div>
            </div>
            <span class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" :class="mic === 'ok' ? tones.good : tones.warn">
              <component :is="mic === 'ok' ? CircleCheck : CircleAlert" class="size-3.5" /> {{ mic === 'ok' ? 'Ready' : mic === 'insecure' ? 'Not on this address' : mic === 'denied' ? 'Blocked' : 'None found' }}
            </span>
          </div>

          <template v-if="mic === 'ok'">
            <p class="text-sm text-pretty text-muted-foreground">For a conversation, double-click <b class="text-foreground">Talk</b> or click <b class="text-foreground">Chat</b>: it listens again after every answer until you say nothing. For one question, hold <b class="text-foreground">Talk</b> while you speak and let go when you are done, or click it once and speak: it stops when you stop talking, and after {{ view.recordSeconds }} seconds at the latest. The recording goes to this server's own speech service, exactly as a robot's would. The first time, the browser asks whether this page may use the microphone.</p>
            <div class="flex flex-wrap items-center gap-3">
              <Button variant="secondary" size="sm" class="rounded-xl" :disabled="checking" @click="checkMic"><LoaderCircle v-if="checking" class="animate-spin" /><Mic v-else /> Check the microphone</Button>
              <p class="text-sm" :class="view.wake === 'problem' ? 'text-warn-text' : 'text-muted-foreground'">
                <AudioLines class="mr-1 inline size-4" />
                <template v-if="!settings?.wake.enabled">The wake word is off. <NuxtLink :to="its('/wake')" class="font-semibold text-primary">Switch it on</NuxtLink> and it works here too.</template>
                <template v-else-if="view.wake === 'listening'">Listening for the wake word: say it, then your question.</template>
                <template v-else-if="view.wake === 'problem'">Wake word: {{ view.wakeNote }}</template>
                <template v-else-if="on">Starting to listen for the wake word…</template>
                <template v-else>The wake word is on: it listens once the robot is switched on.</template>
              </p>
            </div>
          </template>

          <template v-else-if="mic === 'insecure'">
            <p class="text-sm text-pretty text-muted-foreground">
              Browsers only hand a page the microphone when the page is secure (https). You opened the portal at <b class="text-foreground">{{ here.origin }}</b>, which is plain http, so here you <b class="text-foreground">type</b> instead of talk.
              Everything else is the same: it hears your sentence, thinks, and answers out loud. To talk to it, open the portal one of these ways.
            </p>
            <div class="rounded-2xl border p-4">
              <p class="flex items-center gap-2 font-bold"><Lock class="size-4 text-primary" /> The portal's secure address</p>
              <p class="mt-1 text-sm text-pretty text-muted-foreground">The same portal on a second port, over https. Nothing to install.</p>
              <p v-if="status && !status.secure.allowed" class="mt-2 text-sm font-semibold text-warn-text">It is switched off on this server (PICO_BOT_SECURE_PORTAL=off in its env file).</p>
              <template v-else-if="status?.secure.open">
                <a :href="secureUrl" class="mt-3 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"><ExternalLink class="size-4" /> Open {{ secureUrl }}</a>
                <p class="mt-3 text-sm text-pretty text-muted-foreground">
                  The first time, your browser warns that the connection is not private. That is expected: this server made its own certificate and no authority has signed it. Choose <b class="text-foreground">Advanced</b>, then <b class="text-foreground">Continue</b> (Chrome, Edge) or <b class="text-foreground">Accept the risk</b> (Firefox). What travels is encrypted either way; the warning is about not knowing who is at the other end, and on your own network that is your own server.
                </p>
                <Button variant="ghost" size="sm" class="mt-1 -ml-2" :disabled="switching" @click="secure(false)">Switch the secure address off</Button>
              </template>
              <template v-else>
                <Button class="mt-3 rounded-xl" :disabled="switching || !status" @click="secure(true)"><LoaderCircle v-if="switching" class="animate-spin" /><Lock v-else /> Switch it on</Button>
                <p v-if="status?.secure.problem" class="mt-2 text-sm font-semibold text-warn-text">{{ status.secure.problem }}</p>
                <p class="mt-2 text-xs text-pretty text-muted-foreground">Opens port {{ status?.secure.port ?? 8099 }} on this server for the portal, with the same password (if you set one) as here. You can switch it off again at any time.</p>
              </template>
            </div>
            <details class="rounded-2xl border p-4 text-sm">
              <summary class="cursor-pointer font-bold">Or: tell Chrome or Edge to trust this address</summary>
              <ol class="mt-3 list-decimal space-y-2 pl-5 text-pretty text-muted-foreground">
                <li>Open this in a new tab (Edge: replace chrome with edge): <input readonly value="chrome://flags/#unsafely-treat-insecure-origin-as-secure" aria-label="The browser setting to open" class="mt-1 w-full rounded-lg border bg-background/50 px-2 py-1 font-mono text-xs text-foreground" @focus="selectAll"></li>
                <li>Put this address in its box and set it to Enabled: <input readonly :value="here.origin" aria-label="This portal's address" class="mt-1 w-full rounded-lg border bg-background/50 px-2 py-1 font-mono text-xs text-foreground" @focus="selectAll"></li>
                <li>Restart the browser and come back to this page.</li>
              </ol>
              <p class="mt-2 text-xs text-muted-foreground">Only on this computer and in this browser; no warning page afterwards.</p>
            </details>
            <p class="text-xs text-pretty text-muted-foreground">Already have https in front of the portal (a reverse proxy, or Tailscale Serve on your tailnet)? Open the portal there and the microphone simply works.</p>
          </template>

          <template v-else-if="mic === 'denied'">
            <p class="text-sm text-pretty text-muted-foreground">This browser was told not to let the portal use the microphone. Click the padlock (or the slider icon) at the left of the address bar, allow the microphone for this site, and reload. Until then, type to it: the rest is the same.</p>
          </template>
          <template v-else>
            <p class="text-sm text-pretty text-muted-foreground">This browser offers no microphone to the page. Type to it instead: it hears your sentence, thinks, and answers out loud all the same.</p>
          </template>
          <p v-if="here.secure && status?.secure.open" class="text-xs text-muted-foreground"><DoorOpen class="mr-1 inline size-3.5" /> The portal's secure address (port {{ status.secure.port }}) is switched on. <button type="button" class="font-semibold text-primary" :disabled="switching" @click="secure(false)">Switch it off</button></p>
        </Card>

        <!-- Parts -->
        <Card class="gap-4 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Puzzle class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">Its parts</h2>
              <p class="text-sm text-muted-foreground">Build it the way yours will be, or take a part away to see how it copes without.</p>
            </div>
          </div>
          <Field label="Chest lights" hint="The red module shows every drawing in red; a colour panel uses each drawing's own colour.">
            <Segmented v-model="chestKind" :options="chestKinds" size="sm" />
          </Field>
          <Field v-for="p in partRows" :key="p.key" inline :label="p.label" :hint="p.hint">
            <Switch :model-value="parts[p.key]" :aria-label="p.label" @update:model-value="(to: boolean) => v.setParts({ [p.key]: to })" />
          </Field>
        </Card>

        <!-- What it is doing -->
        <Card class="gap-3 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><ScrollText class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">What it is doing</h2>
              <p class="text-sm text-muted-foreground">What the server asks of it and what it reports back, newest first.</p>
            </div>
          </div>
          <p v-if="!view.log.length" class="text-sm text-muted-foreground">Nothing yet. Switch it on.</p>
          <ol v-else class="max-h-72 space-y-1 overflow-y-auto pr-1 text-sm" tabindex="0" aria-label="What the virtual robot did">
            <li v-for="(l, i) in view.log" :key="`${l.at}-${i}`" class="flex gap-2">
              <span class="w-[4.2rem] shrink-0 font-mono text-xs leading-5 text-muted-foreground">{{ time(l.at) }}</span>
              <span class="w-3 shrink-0 text-center text-muted-foreground" :title="logWords[l.kind]" aria-hidden="true">{{ logIcon[l.kind] }}</span>
              <span class="min-w-0 text-pretty break-words" :class="l.kind === 'note' && 'text-muted-foreground'"><span class="sr-only">{{ logWords[l.kind] }}: </span>{{ l.text }}</span>
            </li>
          </ol>
        </Card>

        <!-- Honest about what it is -->
        <Card class="gap-3 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><MonitorPlay class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">How close to the real thing</h2>
              <p class="text-sm text-muted-foreground">What is real here, and what is only drawn.</p>
            </div>
          </div>
          <ul class="space-y-2 text-sm text-pretty text-muted-foreground">
            <li class="flex gap-2"><CircleCheck class="mt-0.5 size-4 shrink-0 text-good" /> <span><b class="text-foreground">The server's side is the real one.</b> It checks in, gets its settings and is told what to do through the same routes as a robot on a desk. Your voice goes through the same speech service, the same commands and AI, and the same voice comes back. Reminders, timers, music and quirks reach it like any robot.</span></li>
            <li class="flex gap-2"><CircleCheck class="mt-0.5 size-4 shrink-0 text-good" /> <span><b class="text-foreground">Its behaviour follows the robot's own program</b> step by step: what wakes it, when it rests, how it reacts to a pat or to being cut short. The face, chest and chime are the same drawings and notes the firmware uses.</span></li>
            <li class="flex gap-2"><SlidersHorizontal class="mt-0.5 size-4 shrink-0 text-primary" /> <span><b class="text-foreground">The body is your computer.</b> A good microphone and speakers are kinder than a tiny one in a printed head, a screen is sharper than the round display, and nothing here tells you about Wi-Fi range, power or wiring. It is the program's behaviour rewritten for the browser, not the board's own code running.</span></li>
            <li class="flex gap-2"><FastForward class="mt-0.5 size-4 shrink-0 text-primary" /> <span><b class="text-foreground">It is kept apart from your real robots.</b> Nothing it does counts on Stats or for badges, it is left out of Diagnostics, updates and "is somebody at the desk" for other systems, and it sends no webhooks. Conversations with it are real, though: the AI is paid for them and remembers them.</span></li>
          </ul>
        </Card>
      </div>
    </div>
  </div>
</template>
