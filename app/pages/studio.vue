<script setup lang="ts">
import { useWindowSize } from '@vueuse/core'
import { clone } from '~/lib/utils'
import { AlarmClock, BrainCircuit, Brush, Check, Clapperboard, CloudSun, Ear, HeartPulse, MessageCircle, Palette, Pause, Play, Power, RotateCcw, Smile, Sparkles, VolumeX } from '@lucide/vue'
import { chimes, startupTimeline } from '~~/shared/startup'
import { playChime } from '~/lib/chime'
import { allChestAnimations } from '~~/shared/chest'
import { expressions, faceTheme, faceThemes } from '~~/shared/face'
import { chestWhen, expressionWhen } from '~~/shared/usage'
import type { FaceThemeKey } from '~~/shared/face'
import { faceLook, lookQuirks } from '~~/shared/settings'
import type { Settings } from '~~/shared/settings'
import { shells } from '~~/shared/shell'
import { clockFace, clockFaces, clockPalette } from '~~/shared/clock'
import { reactions } from '~~/shared/reactions'
import { eyeMoveKeys } from '~~/shared/life'
import { season as seasonOf, seasonWorn, seasons } from '~~/shared/seasons'

const { settings, robotId, save } = useSettings({ hold: true })
const { today } = useToday()
/** What the day changed about its look, if it may (the card "Let the day change its look"). */
const mine = computed(() => today.value?.robots.find((r) => r.id === robotId.value))
const face = ref<Settings['face'] | null>(null)
const chest = ref<Settings['chest'] | null>(null)
const clock = ref<Settings['clock'] | null>(null)
const startup = ref<Settings['startup'] | null>(null)
const motion = ref<Settings['motion'] | null>(null)
/** The habits that may change its look (which are kept with its other quirks). */
const habits = ref<Record<string, boolean>>({})
const habitsOf = (s: Settings) => Object.fromEntries(lookQuirks.map((key) => [key, s.quirks.on[key] !== false]))
function reset() {
  if (!settings.value) return
  face.value = clone(settings.value.face)
  chest.value = clone(settings.value.chest)
  clock.value = clone(settings.value.clock)
  startup.value = clone(settings.value.startup)
  motion.value = clone(settings.value.motion)
  habits.value = habitsOf(settings.value)
}
watch(settings, (s) => s && !face.value && reset(), { immediate: true })

/** A whole look was put on: this page starts again from what the robot has now, and the preview shows it. */
function worn() {
  reset()
  if (face.value && chest.value) Object.assign(show, { expression: face.value.idleExpression, chest: chest.value.idleAnimation, thinking: false, clock: false })
}

const show = reactive({ expression: 'neutral', chest: 'heartbeat', thinking: false, gesture: null as string | null, clock: false })
watch(face, (f) => f && (show.expression = f.idleExpression), { once: true })
watch(chest, (c) => c && (show.chest = c.idleAnimation), { once: true })
const look = computed(() => faceLook(face.value))
// At rest the preview wears what the robot wears: also when the day changed that.
const wornNow = computed(() => (face.value?.followsDay ? mine.value?.worn ?? null : null))
const dayLook = computed(() => {
  const [f, c, s] = [face.value, chest.value, settings.value]
  if (!wornNow.value || !f || !c || !s) return null
  return show.expression === f.idleExpression && show.chest === c.idleAnimation && f.idleExpression === s.face.idleExpression && c.idleAnimation === s.chest.idleAnimation && f.theme === s.face.theme ? wornNow.value : null
})
const shown = computed(() => ({ look: faceLook(face.value, dayLook.value?.theme), expression: dayLook.value?.expression ?? show.expression, chest: dayLook.value?.chest ?? show.chest }))
const anims = computed(() => allChestAnimations(chest.value?.custom ?? []))

const changed = computed(
  () =>
    settings.value &&
    face.value &&
    chest.value &&
    clock.value &&
    startup.value &&
    motion.value &&
    (JSON.stringify(habitsOf(settings.value)) !== JSON.stringify(habits.value) ||
      JSON.stringify(settings.value.motion) !== JSON.stringify(motion.value) ||
      JSON.stringify(settings.value.face) !== JSON.stringify(face.value) ||
      JSON.stringify(settings.value.startup) !== JSON.stringify(startup.value) ||
      JSON.stringify(settings.value.chest) !== JSON.stringify(chest.value) ||
      JSON.stringify(settings.value.clock) !== JSON.stringify(clock.value)),
)
const saving = ref(false)
async function saveAll() {
  if (!face.value || !chest.value || !clock.value || !startup.value || !motion.value) return
  saving.value = true
  const ownHabits = JSON.stringify(habitsOf(settings.value!)) !== JSON.stringify(habits.value)
  const ok =
    (await save('face', face.value, true)) &&
    (await save('chest', chest.value, true)) &&
    (await save('clock', clock.value, true)) &&
    (await save('startup', startup.value, true)) &&
    (await save('motion', motion.value, true)) &&
    (!ownHabits || (await save('quirks', { on: { ...settings.value!.quirks.on, ...habits.value } }, true)))
  saving.value = false
  if (ok) useToast().good('Saved. It changes its look within a few seconds.')
  return Boolean(ok)
}

function pickTheme(key: FaceThemeKey) {
  if (!face.value) return
  const t = faceTheme(key)
  Object.assign(face.value, { theme: key, eyeColor: t.eyeColor, backgroundColor: t.backgroundColor, accentColor: t.accentColor })
  show.thinking = false
}
const themeColorsChanged = computed(() => {
  if (!face.value) return false
  const t = faceTheme(face.value.theme)
  return t.eyeColor !== face.value.eyeColor || t.backgroundColor !== face.value.backgroundColor || t.accentColor !== face.value.accentColor
})

// --- On a phone the preview is at the top of a long page: once it has scrolled away, the same
// robot shrinks into the corner, so a tap on a face far down the page still shows what it does. ---
const { width: screenWidth } = useWindowSize()
const previewSize = computed(() => Math.max(220, Math.min(300, screenWidth.value - 96)))
const previewHome = ref<HTMLElement>()
const previewAway = ref(false)
let previewWatch: IntersectionObserver | undefined
watch(previewHome, (el) => {
  previewWatch?.disconnect()
  if (!el) return
  previewWatch = new IntersectionObserver(([e]) => (previewAway.value = !e!.isIntersecting && e!.boundingClientRect.top < 0), { rootMargin: '-110px 0px 0px 0px' })
  previewWatch.observe(el)
})
onBeforeUnmount(() => previewWatch?.disconnect())
const floating = computed(() => previewAway.value && screenWidth.value < 1280)
const backToPreview = () => window.scrollTo({ top: 0, behavior: 'smooth' })

// --- Coming alive: talking, listening, reactions and seasonal looks ---
const preview = useTemplateRef<{ react: (name: string) => void; eyes: (name: string) => void }>('preview')
const live = reactive({ speaking: false, hearing: false })
function quiet() {
  live.speaking = live.hearing = false
}
function talk() {
  const on = !live.speaking
  stopReel()
  quiet()
  show.thinking = show.clock = false
  live.speaking = on
}
function listen() {
  const on = !live.hearing
  stopReel()
  quiet()
  show.thinking = show.clock = false
  live.hearing = on
}
function react(key: string) {
  stopReel()
  quiet()
  show.thinking = show.clock = false
  preview.value?.react(key)
}
const eyeMoveLabels: Record<string, string> = { nod: 'Nod', shake: 'Shake', roll: 'Roll', dart: 'Look both ways', ponder: 'Look up and away', dip: 'Look down' }
/** The look it wears here: the one picked, or today's own when it follows the calendar. */
const wearing = computed(() => {
  const now = new Date()
  return face.value ? seasonWorn(face.value, now.getMonth() + 1, now.getDate(), mine.value?.occasion) : null
})
const seasonDates = (s: (typeof seasons)[number]) => {
  const day = (md: string) => new Date(2001, Number(md.slice(0, 2)) - 1, Number(md.slice(3))).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return s.from ? (s.from === s.to ? day(s.from) : `${day(s.from)} to ${day(s.to!)}`) : 'birthdays'
}

function try_(key: string) {
  quiet()
  show.expression = key
  show.thinking = false
  show.clock = false
  stopReel()
}

// --- The clock while resting ---
const clockPreview = computed(() => {
  if (!clock.value) return null
  return { face: clock.value.face, colors: clockPalette(clock.value.face, clock.value.matchFace, look.value, clock.value.own), options: clock.value, timeZone: clock.value.timeZone }
})
const clockColors = computed({
  get: () => (clock.value?.matchFace ? 'face' : 'own'),
  set: (v: string) => clock.value && (clock.value.matchFace = v === 'face'),
})
function pickClock(key: string) {
  if (!clock.value) return
  clock.value.face = key as Settings['clock']['face']
  showClock()
}
function showClock() {
  stopReel()
  show.thinking = false
  show.clock = true
}
const timeZones = (() => {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return [] as string[]
  }
})()
// Weather faces and the chest's "Current weather" use the portal's weather (Weather & calendar).
const { live: liveWeather, report: weatherReport } = useWeather()
const clockGroups = computed(() => [
  { key: 'clocks', label: 'Clocks', faces: clockFaces.filter((c) => c.kind !== 'weather') },
  { key: 'weather', label: 'Weather', faces: clockFaces.filter((c) => c.kind === 'weather') },
])
const restingIsWeather = computed(() => clockFace(clock.value?.face).kind === 'weather')

const zoneNow = computed(() => {
  const tz = clock.value?.timeZone || settings.value?.serverTimeZone
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hour: '2-digit', minute: '2-digit', hourCycle: clock.value?.hour24 === false ? 'h12' : 'h23' }).format(new Date())
  } catch {
    return ''
  }
})

// --- The power-on show ---
const booting = ref(0)
const bootPlaying = ref(false)
let stopSound = () => {}
const volume = computed(() => settings.value?.voice.volume ?? 70)
function playStartup() {
  stopReel()
  stopSound()
  show.thinking = false
  show.clock = false
  booting.value++
  bootPlaying.value = true
  if (startup.value && startup.value.chime !== 'off') stopSound = playChime(startup.value.chime, volume.value, startupTimeline.chimeAt)
}
function pickChime(key: Settings['startup']['chime']) {
  if (!startup.value) return
  startup.value.chime = key
  stopSound()
  if (key !== 'off') stopSound = playChime(key, volume.value)
}
onBeforeUnmount(() => stopSound())

// The mood reel: every face in turn, with a matching chest animation and gesture.
const reelMoods: Record<string, [string, string | null]> = {
  happy: ['happy', 'flap'],
  love: ['heartbeat', null],
  excited: ['happy', 'cheer'],
  sad: ['off', 'droop'],
  sleepy: ['sleeping', null],
  thinking: ['thinking', null],
  listening: ['listening', null],
  confused: ['notification', null],
  dizzy: ['thinking', 'dance'],
  scared: ['warning', null],
  surprised: ['notification', null],
}
let reel: ReturnType<typeof setInterval> | undefined
const reeling = ref(false)
function startReel() {
  stopReel()
  reeling.value = true
  show.thinking = false
  show.clock = false
  let i = 0
  const next = () => {
    const e = expressions[i % expressions.length]!
    show.expression = e.key
    const [c, g] = reelMoods[e.key] ?? [chest.value?.idleAnimation ?? 'heartbeat', null]
    show.chest = c
    show.gesture = null
    if (g) nextTick(() => (show.gesture = g))
    i++
  }
  next()
  reel = setInterval(next, 2200)
}
function stopReel() {
  clearInterval(reel)
  reeling.value = false
}
onBeforeUnmount(stopReel)

function colorOf(key: string) {
  return chest.value?.colors[key] ?? anims.value.find((a) => a.key === key)?.color ?? '#ff3b30'
}
function setColor(key: string, value: string) {
  if (chest.value) chest.value.colors = { ...chest.value.colors, [key]: value }
}
const groups = [
  { key: 'mood', label: 'Moods' },
  { key: 'status', label: 'Status' },
  { key: 'weather', label: 'Weather' },
  { key: 'custom', label: 'Yours' },
] as const

// A long page, so in tabs. The robot itself stays in view on all of them.
const tabs = [
  { key: 'face', label: 'Face' },
  { key: 'looks', label: 'Looks & pictures' },
  { key: 'alive', label: 'Coming alive' },
  { key: 'clock', label: 'Clock & weather' },
  { key: 'chest', label: 'Chest' },
]
const tab = usePageTabs(tabs)
</script>

<template>
  <div v-if="face && chest && clock && startup && motion" class="pb-16">
    <PageHeader eyebrow="Look & feel" title="Face & chest" subtitle="Pick a face theme, tune the colours and try every mood. The robot here moves exactly like the real one will." plain />
    <PageTabs v-model="tab" :tabs="tabs" />

    <div class="grid gap-6 xl:grid-cols-[minmax(0,400px)_1fr]">
      <!-- Preview -->
      <div class="space-y-4 xl:sticky xl:top-16 xl:self-start">
        <Card class="hero-gradient items-center gap-4 px-6">
          <div ref="previewHome" class="max-w-full" :style="{ width: `${previewSize}px`, height: `${previewSize * 1.18}px` }">
          <Teleport to="body" :disabled="!floating">
          <div
            :role="floating ? 'button' : undefined"
            :tabindex="floating ? 0 : undefined"
            :class="floating && 'glass fixed top-[7.25rem] right-3 z-20 origin-top-right scale-[0.32] rounded-[4rem] border-2 p-6 shadow-2xl print:hidden'"
            :aria-label="floating ? 'The preview. Tap to go back up to it.' : undefined"
            @keydown.enter="floating && backToPreview()"
            @click="floating && backToPreview()"
          >
          <RobotPreview
            ref="preview"
            :size="previewSize"
            :expression="live.hearing ? 'listening' : shown.expression"
            :speaking="live.speaking"
            :hearing="live.hearing"
            :talking-mouth="face.talkingMouth"
            :talk-with-arms="motion.talkWithArms"
            :season="wearing"
            :chest="shown.chest"
            :thinking="show.thinking"
            :gesture="show.gesture"
            :look="shown.look"
            :shell="face.shell"
            :chest-color="colorOf(shown.chest)"
            :chest-custom="chest.custom"
            :chest-weather-temp="chest.weatherTemp"
            :mono="chest.driver === 'max7219'"
            :look-around="face.lookAround"
            :blink-every="face.blinkEverySeconds"
            :clock="show.clock ? clockPreview : null"
            :startup="booting"
            @startup-done="bootPlaying = false"
          />
          </div>
          </Teleport>
          </div>
          <div v-if="bootPlaying" class="flex items-center gap-2 text-sm font-bold"><span>Starting up…</span></div>
          <div v-else class="flex items-center gap-2 text-sm font-bold">
            <span>{{ show.clock ? (restingIsWeather ? `${clockFace(clock?.face).label} face` : `${clockFace(clock?.face).label} clock`) : show.thinking ? 'Thinking…' : expressions.find((e) => e.key === shown.expression)?.label }}</span>
            <span class="text-muted-foreground">·</span>
            <span>{{ anims.find((a) => a.key === shown.chest)?.label }}</span>
          </div>
          <DayLookNote v-if="wornNow && robotId" :robot-id="robotId" :worn="wornNow" @stopped="face!.followsDay = false" />
          <div class="flex w-full flex-wrap justify-center gap-2">
            <Button v-if="!reeling" variant="outline" size="sm" class="rounded-full" @click="startReel"><Clapperboard /> Play every mood</Button>
            <Button v-else size="sm" class="rounded-full" @click="stopReel"><Pause /> Stop</Button>
            <Button variant="outline" size="sm" class="rounded-full" @click="(show.thinking = !show.thinking), (show.clock = false), stopReel()"><BrainCircuit /> {{ show.thinking ? 'Stop thinking' : 'AI thinking' }}</Button>
            <Button variant="outline" size="sm" class="rounded-full" @click="show.clock ? (show.clock = false) : showClock()"><component :is="restingIsWeather ? CloudSun : AlarmClock" /> {{ show.clock ? 'Back to the eyes' : 'Resting face' }}</Button>
            <Button :variant="live.speaking ? 'default' : 'outline'" size="sm" class="rounded-full" @click="talk"><MessageCircle /> {{ live.speaking ? 'Stop talking' : 'Talk' }}</Button>
            <Button :variant="live.hearing ? 'default' : 'outline'" size="sm" class="rounded-full" @click="listen"><Ear /> {{ live.hearing ? 'Stop listening' : 'Listen' }}</Button>
            <Button variant="outline" size="sm" class="rounded-full" @click="playStartup"><Power /> Power on</Button>
          </div>
        </Card>
        <Card v-show="tab === 'face'" data-tab="face" class="gap-3 px-5 py-4">
          <p class="text-xs font-bold tracking-wider text-muted-foreground uppercase">Body colour</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="s in shells"
              :key="s.key"
              type="button"
              class="size-8 rounded-xl border-2 shadow-sm transition-transform hover:scale-110"
              :class="face.shell === s.key ? 'border-foreground scale-110' : 'border-transparent'"
              :style="{ background: `linear-gradient(${s.hi}, ${s.lo})` }"
              :title="s.label"
              :aria-label="`${s.label} body`"
              @click="face.shell = s.key"
            />
          </div>
          <p class="text-xs text-muted-foreground">Match the filament you printed it in. Only changes the pictures here.</p>
        </Card>
      </div>

      <!-- Settings -->
      <div class="min-w-0 space-y-6">
        <LooksCard v-show="tab === 'looks'" data-tab="looks" :robot-id="robotId" :changed="Boolean(changed)" :save-all="saveAll" @worn="worn" />
        <DayLookCard v-show="tab === 'face'" v-model:follows="face.followsDay" v-model:habits="habits" data-tab="face" :alive="Boolean(settings?.quirks.enabled)" />
        <!-- Themes -->
        <Card v-show="tab === 'face'" data-tab="face" class="gap-5 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Sparkles class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">Face theme</h2>
              <p class="text-sm text-muted-foreground">How the eyes are drawn. Every theme does every expression.</p>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <button
              v-for="t in faceThemes"
              :key="t.key"
              type="button"
              class="group relative flex flex-col items-center gap-2 rounded-2xl border bg-background/40 p-3 text-center transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg"
              :class="face.theme === t.key && 'border-primary ring-2 ring-primary/30'"
              @click="pickTheme(t.key)"
            >
              <span v-if="face.theme === t.key" class="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check class="size-3" /></span>
              <div class="size-24 overflow-hidden rounded-full shadow-inner ring-4 ring-black/10 transition-transform group-hover:scale-105">
                <RobotFace
                  :expression="face.theme === t.key ? show.expression : 'happy'"
                  :look="face.theme === t.key ? look : { theme: t.key, eyeColor: t.eyeColor, backgroundColor: t.backgroundColor, accentColor: t.accentColor }"
                  :look-around="face.theme === t.key"
                  :blink-every="face.theme === t.key ? face.blinkEverySeconds : 0"
                />
              </div>
              <span class="text-sm font-extrabold">{{ t.label }}</span>
              <span class="text-xs leading-snug text-muted-foreground">{{ t.blurb }}</span>
            </button>
          </div>
        </Card>

        <!-- Colours -->
        <Card v-show="tab === 'face'" data-tab="face" class="gap-6 px-6">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Palette class="size-5" /></span>
              <div>
                <h2 class="text-lg font-extrabold">Colours</h2>
                <p class="text-sm text-muted-foreground">Start from the theme's colours, then make them yours.</p>
              </div>
            </div>
            <Button v-if="themeColorsChanged" variant="ghost" size="sm" @click="pickTheme(face.theme)"><RotateCcw /> Theme colours</Button>
          </div>
          <Field label="Eye colour"><ColorField v-model="face.eyeColor" /></Field>
          <Field label="Screen background" hint="Black looks best on these screens; a dark tint gives a softer glow.">
            <ColorField v-model="face.backgroundColor" :swatches="['#000000', '#0b0f18', '#101a2b', '#140d24', '#0d1f1a', '#f4f1ea']" />
          </Field>
          <Field label="Cheeks, hearts and sparkles" hint="Shown when it's in love, shy or excited.">
            <ColorField v-model="face.accentColor" :swatches="['#ff6b9a', '#ff7eb6', '#ff7a8a', '#ffb03c', '#ffd447', '#7cf2c1']" />
          </Field>
        </Card>

        <EyeTuning v-show="tab === 'face'" v-model="face" data-tab="face" @touch="try_('neutral')" />

        <!-- Expressions -->
        <Card v-show="tab === 'face'" data-tab="face" class="gap-5 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Smile class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">Expressions</h2>
              <p class="text-sm text-muted-foreground">{{ expressions.length }} moods. Every one has its moments in daily use, and the AI picks one to match what it says. Tap one to try it.</p>
            </div>
          </div>
          <div class="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
            <button
              v-for="e in expressions"
              :key="e.key"
              type="button"
              class="flex flex-col items-center gap-1 rounded-2xl border p-1.5 transition-all hover:border-primary/60"
              :class="show.expression === e.key && !show.thinking && 'border-primary bg-primary/10 ring-2 ring-primary/30'"
              :title="e.use"
              @click="try_(e.key)"
            >
              <div class="aspect-square w-full overflow-hidden rounded-full"><RobotFace :expression="e.key" :look="look" :look-around="false" :blink-every="0" /></div>
              <span class="truncate text-[11px] font-bold">{{ e.label }}</span>
            </button>
          </div>
          <p class="rounded-xl bg-muted/50 px-4 py-2.5 text-sm" aria-live="polite">
            <span class="font-bold">{{ expressions.find((e) => e.key === show.expression)?.label }}: when you'll see it.</span>{{ ' ' }}
            <span class="text-muted-foreground">{{ expressionWhen[show.expression] }}</span>
          </p>
          <div class="grid gap-6 sm:grid-cols-2">
            <Field label="Resting face" hint="What the robot looks like when nothing is happening.">
              <Select v-model="face.idleExpression" @change="try_(face.idleExpression)">
                <option v-for="e in expressions" :key="e.key" :value="e.key">{{ e.emoji }} {{ e.label }}</option>
              </Select>
            </Field>
            <Field :label="`Screen brightness: ${face.brightness}%`">
              <input v-model.number="face.brightness" type="range" min="5" max="100" class="w-full" />
            </Field>
            <Field :label="face.blinkEverySeconds ? `Blink about every ${face.blinkEverySeconds} s` : 'Never blink'">
              <input v-model.number="face.blinkEverySeconds" type="range" min="0" max="15" class="w-full" />
            </Field>
            <Field :label="face.sleepAfterMinutes ? `Doze off after ${face.sleepAfterMinutes} min alone` : 'Never doze off'" hint="Sleepy eyes, Zzz on the chest and a dimmer screen; a touch or a command wakes it.">
              <input v-model.number="face.sleepAfterMinutes" type="range" min="0" max="120" step="5" class="w-full" />
            </Field>
          </div>
          <Field label="Glance around" hint="The eyes wander now and then, like it's curious." inline><Switch v-model="face.lookAround" /></Field>
          <Field label="Steady eyes" hint="A plainer, more robotic look: the eyes keep their exact shape and size. Off, they grow a touch taller on the side they look to and breathe very slightly." inline><Switch v-model="face.steadyEyes" /></Field>
          <div class="rounded-2xl border bg-background/40 p-4">
            <Field label="While the AI is thinking" hint="Shown between hearing you and answering (usually 2 to 5 seconds).">
              <Segmented
                v-model="face.thinkingStyle"
                :options="[
                  { value: 'neural', label: 'Neural network' },
                  { value: 'face', label: 'Thinking face' },
                ]"
                @update:model-value="face.thinkingStyle === 'neural' ? (show.thinking = true) : try_('thinking')"
              />
            </Field>
            <Field v-if="face.thinkingStyle === 'neural'" label="Network colour" class="mt-4">
              <ColorField v-model="face.neuralColor" :swatches="['#ab77ff', '#93e3fb', '#7cf2c1', '#ffd166', '#ff8fab']" @update:model-value="show.thinking = true" />
            </Field>
          </div>
        </Card>

        <!-- Coming alive -->
        <Card v-show="tab === 'alive'" data-tab="alive" class="gap-5 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><HeartPulse class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">Coming alive</h2>
              <p class="text-sm text-muted-foreground">One face melts into the next, the mouth and the chest follow its voice, and its face, chest and arms react together. Tap a reaction to watch it.</p>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            <button v-for="r in reactions" :key="r.key" type="button" class="flex items-start gap-2 rounded-2xl border bg-background/40 p-2.5 text-left transition-all hover:-translate-y-0.5 hover:border-primary/60" @click="react(r.key)">
              <span class="text-xl leading-none" aria-hidden="true">{{ r.emoji }}</span>
              <span class="min-w-0">
                <span class="block text-sm font-extrabold">{{ r.label }}</span>
                <span class="block text-xs leading-snug text-muted-foreground max-sm:hidden">{{ r.blurb }}</span>
              </span>
            </button>
          </div>
          <div>
            <p class="mb-2 text-xs font-bold tracking-wider text-muted-foreground uppercase">Just the eyes</p>
            <div class="flex flex-wrap gap-2">
              <Button v-for="k in eyeMoveKeys" :key="k" variant="outline" size="sm" class="rounded-full" @click="(quiet(), (show.thinking = show.clock = false), preview?.eyes(k))">{{ eyeMoveLabels[k] ?? k }}</Button>
            </div>
            <p class="mt-2 text-xs text-muted-foreground">With no neck to turn, it nods and shakes its head with its eyes: a nod with a "yes", a shake with a "no".</p>
          </div>
          <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Field label="Its mouth moves when it talks" hint="Opens as wide as its voice is loud, also on faces that have no mouth at rest." inline><Switch v-model="face.talkingMouth" /></Field>
            <Field label="Its arms move while it talks" hint="A small lift on a word it leans on. Needs the arm servos." inline><Switch v-model="motion.talkWithArms" /></Field>
            <Field v-if="face.talkingMouth" :label="`Mouth timing: ${face.lipSyncMs} ms behind`" hint="The speaker plays a moment after the robot hands it the sound. If the mouth moves before you hear the word, raise this; if it trails, lower it.">
              <input v-model.number="face.lipSyncMs" type="range" min="0" max="800" step="10" class="w-full" />
            </Field>
          </div>
          <div class="rounded-2xl border bg-background/40 p-4">
            <Field label="Seasonal looks" hint="A little dressing-up on the screen around the eyes. The eyes stay as they are, and nothing is said or played.">
              <Select v-model="face.seasonal">
                <option v-if="face.followsDay || face.seasonal !== 'off'" value="auto">{{ face.followsDay ? 'Follow the calendar' : 'None' }}</option>
                <option v-if="face.followsDay || face.seasonal === 'off'" value="off">{{ face.followsDay ? 'Never' : 'None' }}</option>
                <option v-for="s in seasons" :key="s.key" :value="s.key">Always: {{ s.label }}</option>
              </Select>
            </Field>
            <div class="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
              <button
                v-for="s in seasons"
                :key="s.key"
                type="button"
                class="flex flex-col items-center gap-1 rounded-2xl border p-2 text-center transition-all hover:border-primary/60"
                :class="wearing === s.key && 'border-primary bg-primary/10 ring-2 ring-primary/30'"
                :title="`Wear ${s.label} all the time`"
                @click="face.seasonal = face.seasonal === s.key ? 'auto' : s.key"
              >
                <div class="size-16 overflow-hidden rounded-full"><RobotFace expression="happy" :look="look" :season="s.key" :look-around="false" :blink-every="0" /></div>
                <span class="text-xs font-extrabold">{{ s.label }}</span>
                <span class="text-[11px] leading-tight text-muted-foreground">{{ seasonDates(s) }}</span>
              </button>
            </div>
            <p v-if="wearing" class="mt-3 text-xs text-muted-foreground">Wearing {{ seasonOf(wearing)?.label }} now{{ face.seasonal === 'auto' ? ', because of the date' : '' }}.</p>
          </div>
        </Card>

        <!-- Power-on show -->
        <Card v-show="tab === 'alive'" data-tab="alive" class="gap-5 px-6">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Power class="size-5" /></span>
              <div>
                <h2 class="text-lg font-extrabold">Power-on show</h2>
                <p class="text-sm text-muted-foreground">Plug it in and it wakes up with a spark, a ring of light round its face and chest, a happy hello and a little chime. About three seconds, no Wi-Fi needed.</p>
              </div>
            </div>
            <Switch v-model="startup.enabled" aria-label="Play the power-on show" />
          </div>
          <div :class="!startup.enabled && 'pointer-events-none opacity-50 transition-opacity'" class="space-y-3">
            <p class="text-sm font-semibold">Chime</p>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <button
                v-for="c in [...chimes, { key: 'off', label: 'Quiet', blurb: 'Just the lights.' }]"
                :key="c.key"
                type="button"
                class="group relative flex flex-col items-start gap-1 rounded-2xl border bg-background/40 p-3 text-left transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg"
                :class="startup.chime === c.key && 'border-primary ring-2 ring-primary/30'"
                @click="pickChime(c.key as Settings['startup']['chime'])"
              >
                <span class="flex size-8 items-center justify-center rounded-full bg-primary/15 text-primary">
                  <VolumeX v-if="c.key === 'off'" class="size-4" />
                  <Play v-else class="size-4" />
                </span>
                <span class="text-sm font-extrabold">{{ c.label }}</span>
                <span class="text-xs leading-snug text-muted-foreground">{{ c.blurb }}</span>
              </button>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-xs text-muted-foreground">Played at the robot's volume ({{ volume }}%, under Voice). Robots without a speaker skip it.</p>
              <Button variant="outline" size="sm" class="rounded-full" @click="playStartup"><Power /> Watch it</Button>
            </div>
            <p class="text-xs text-muted-foreground">A robot picks up a change the next time it checks in, and shows it from its next power-on.</p>
          </div>
        </Card>

        <!-- Clock or weather while resting -->
        <Card v-show="tab === 'clock'" data-tab="clock" class="gap-5 px-6">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><AlarmClock class="size-5" /></span>
              <div>
                <h2 class="text-lg font-extrabold">Clock or weather while resting</h2>
                <p class="text-sm text-muted-foreground">When nobody's around for a while, the eyes make way for a clock or the weather outside. Touch or talk to it and they're back.</p>
              </div>
            </div>
            <Switch v-model="clock.enabled" aria-label="Show a clock or the weather while resting" />
          </div>
          <div :class="!clock.enabled && 'pointer-events-none opacity-50 transition-opacity'" class="space-y-6">
            <div v-for="grp in clockGroups" :key="grp.key" class="space-y-2">
            <div class="flex flex-wrap items-baseline justify-between gap-x-3">
              <p class="text-xs font-bold tracking-wider text-muted-foreground uppercase">{{ grp.label }}</p>
              <p v-if="grp.key === 'weather'" class="text-xs text-muted-foreground">
                <template v-if="liveWeather">Live: {{ weatherReport?.place }}, {{ liveWeather.temp }}°{{ liveWeather.unit }}</template>
                <template v-else>A made-up day for now. <NuxtLink to="/integrations" class="font-semibold text-primary hover:underline">Set your place</NuxtLink> so robots get the real weather.</template>
              </p>
            </div>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <button
                v-for="c in grp.faces"
                :key="c.key"
                type="button"
                class="group relative flex flex-col items-center gap-2 rounded-2xl border bg-background/40 p-3 text-center transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg"
                :class="clock.face === c.key && 'border-primary ring-2 ring-primary/30'"
                @click="pickClock(c.key)"
              >
                <span v-if="clock.face === c.key" class="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check class="size-3" /></span>
                <div class="size-24 overflow-hidden rounded-full shadow-inner ring-4 ring-black/10 transition-transform group-hover:scale-105">
                  <ClockFace :face="c.key" :colors="clockPalette(c.key, clock.matchFace, look, clock.own)" :options="clock" :time-zone="clock.timeZone" />
                </div>
                <span class="text-sm font-extrabold">{{ c.label }}<span v-if="c.kind !== 'weather' && c.label.toLowerCase() !== c.kind" class="font-semibold text-muted-foreground"> · {{ c.kind === 'analog' ? 'Analog' : 'Digital' }}</span></span>
                <span class="text-xs leading-snug text-muted-foreground">{{ c.blurb }}</span>
              </button>
            </div>
            </div>
            <ClockDesigner v-if="clock.face === 'own'" v-model="clock" :look="look" @touch="showClock" />
            <div class="grid gap-6 sm:grid-cols-2">
              <Field :label="`Show it after ${clock.afterMinutes} min alone`" hint="Counting from the last touch, word or command.">
                <input v-model.number="clock.afterMinutes" type="range" min="1" max="60" class="w-full" />
              </Field>
              <Field label="Colours">
                <Segmented
                  v-model="clockColors"
                  size="sm"
                  :options="[
                    { value: 'own', label: 'The clock\'s own' },
                    { value: 'face', label: 'Match the face' },
                  ]"
                  @update:model-value="showClock"
                />
              </Field>
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              <Field label="24-hour time" inline><Switch v-model="clock.hour24" @update:model-value="showClock" /></Field>
              <Field label="Seconds" inline><Switch v-model="clock.showSeconds" @update:model-value="showClock" /></Field>
              <Field label="Date" inline><Switch v-model="clock.showDate" @update:model-value="showClock" /></Field>
            </div>
            <div class="rounded-2xl border bg-background/40 p-4">
              <p class="text-sm font-semibold">What brings the eyes back</p>
              <p class="mb-3 text-xs text-muted-foreground">Anything you switch off still gets answered, then the clock comes straight back. Handy for a bedside clock.</p>
              <div class="grid gap-3 sm:grid-cols-3">
                <Field label="A touch on the head" inline><Switch v-model="clock.wakeOnTouch" /></Field>
                <Field label="Talking to it" hint="Wake word or talk button." inline><Switch v-model="clock.wakeOnVoice" /></Field>
                <Field label="The portal" hint="Commands, timers, reminders." inline><Switch v-model="clock.wakeOnCommand" /></Field>
              </div>
            </div>
            <div class="grid gap-6 sm:grid-cols-2">
              <Field label="Once it dozes off" :hint="face.sleepAfterMinutes ? `After ${face.sleepAfterMinutes} min alone (set under Expressions), the screen dims.` : 'Dozing off is switched off under Expressions.'">
                <Segmented
                  v-model="clock.whileAsleep"
                  size="sm"
                  :options="[
                    { value: 'clock', label: restingIsWeather ? 'Dimmed weather' : 'Dimmed clock' },
                    { value: 'sleepy', label: 'Sleepy face' },
                  ]"
                />
              </Field>
              <Field label="Time zone" shared :hint="zoneNow ? `It's ${zoneNow} there. Also used when it tells you the time.` : undefined">
                <Select v-model="clock.timeZone" @change="showClock">
                  <option value="">This server's ({{ settings?.serverTimeZone ?? 'unknown' }})</option>
                  <option v-for="tz in timeZones" :key="tz" :value="tz">{{ tz.replaceAll('_', ' ') }}</option>
                </Select>
              </Field>
            </div>
          </div>
        </Card>

        <TickerCard v-show="tab === 'looks'" v-model="face" data-tab="looks" :look="look" />
        <SketchCard v-show="tab === 'looks'" v-model="face" data-tab="looks" :look="look" />
        <PlayingCard v-show="tab === 'looks'" v-model="face" data-tab="looks" :look="look" />
        <PictureCard v-show="tab === 'looks'" data-tab="looks" :robot-id="robotId" />

        <!-- Chest -->
        <Card v-show="tab === 'chest'" data-tab="chest" class="gap-6 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary">
              <span class="grid grid-cols-3 gap-0.5"><span v-for="i in 9" :key="i" class="size-1 rounded-full bg-current" /></span>
            </span>
            <div>
              <h2 class="text-lg font-extrabold">Chest</h2>
              <p class="text-sm text-muted-foreground">The 8x8 LED matrix. Tap an animation to play it on the preview.</p>
            </div>
          </div>
          <div v-for="grp in groups.filter((g) => anims.some((a) => a.group === g.key))" :key="grp.key" class="space-y-2">
            <p class="text-xs font-bold tracking-wider text-muted-foreground uppercase">{{ grp.label }}</p>
            <div class="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
              <button
                v-for="a in anims.filter((a) => a.group === grp.key)"
                :key="a.key"
                type="button"
                class="flex flex-col items-center gap-1.5 rounded-2xl border p-2 transition-all hover:border-primary/60"
                :class="show.chest === a.key && 'border-primary bg-primary/10 ring-2 ring-primary/30'"
                @click="show.chest = a.key"
              >
                <div class="rounded-lg bg-[#17181c] p-1.5"><ChestMatrix :animation="a.key" :custom="chest.custom" :dot="5" :mono="chest.driver === 'max7219'" :color="colorOf(a.key)" :weather-temp="chest.weatherTemp" /></div>
                <span class="truncate text-[11px] font-bold">{{ a.label }}</span>
              </button>
            </div>
          </div>
          <p v-if="chestWhen[show.chest] || show.chest.startsWith('custom')" class="rounded-xl bg-muted/50 px-4 py-2.5 text-sm" aria-live="polite">
            <span class="font-bold">{{ anims.find((a) => a.key === show.chest)?.label }}: when you'll see it.</span>{{ ' ' }}
            <span class="text-muted-foreground">{{ chestWhen[show.chest] ?? 'Your own drawing: when you pick it as the resting chest, send it from a robot\'s page, or say “draw ' + (anims.find((a) => a.key === show.chest)?.label ?? '').toLowerCase() + '”.' }}</span>
          </p>
          <Field label="Kind of matrix" hint="A MAX7219 module has one colour (usually red). A WS2812 / NeoPixel panel can show every colour.">
            <Segmented
              v-model="chest.driver"
              :options="[
                { value: 'max7219', label: 'MAX7219 (one colour)' },
                { value: 'ws2812', label: 'WS2812 (full colour)' },
              ]"
            />
          </Field>
          <div class="grid gap-6 sm:grid-cols-2">
            <Field label="Resting animation">
              <Select v-model="chest.idleAnimation" @change="show.chest = chest.idleAnimation">
                <option v-for="a in anims" :key="a.key" :value="a.key">{{ a.label }}</option>
              </Select>
            </Field>
            <Field :label="`Brightness: ${chest.brightness}%`">
              <input v-model.number="chest.brightness" type="range" min="1" max="100" class="w-full" />
            </Field>
            <div v-if="chest.idleAnimation === 'weather'" class="flex items-start gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 sm:col-span-2">
              <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary"><CloudSun class="size-5" /></span>
              <div class="flex-1 space-y-2">
                <p class="text-sm font-bold">Current weather</p>
                <p class="text-xs text-muted-foreground">
                  The chest shows the sky outside right now and changes with it.
                  <template v-if="liveWeather">Now: {{ weatherReport?.place }}, {{ liveWeather.temp }}°{{ liveWeather.unit }}.</template>
                  <template v-else>No place set yet, so robots show a cloud. <NuxtLink to="/integrations" class="font-semibold text-primary hover:underline">Set your place</NuxtLink>.</template>
                </p>
                <Field label="Temperature after the icon" hint="Four seconds of sky, then the number (from -9 to 99)." inline><Switch v-model="chest.weatherTemp" @update:model-value="show.chest = 'weather'" /></Field>
              </div>
            </div>
            <Field label="Mounted turned" hint="If the animations show up sideways or upside down.">
              <Segmented
                v-model="chest.rotate"
                size="sm"
                :options="[
                  { value: 0, label: '0°' },
                  { value: 90, label: '90°' },
                  { value: 180, label: '180°' },
                  { value: 270, label: '270°' },
                ]"
              />
            </Field>
            <div class="space-y-4">
              <Field label="Mirrored" inline><Switch v-model="chest.mirror" /></Field>
              <Field v-if="chest.driver === 'ws2812'" label="Zig-zag wiring" hint="Every other row runs backwards (common on panels)." inline><Switch v-model="chest.serpentine" /></Field>
            </div>
          </div>
          <div v-if="chest.driver === 'ws2812'" class="space-y-3 border-t pt-5">
            <p class="text-sm font-semibold">Colours per animation</p>
            <div class="grid gap-2 sm:grid-cols-2">
              <label v-for="a in anims.filter((a) => a.key !== 'off' && a.key !== 'weather')" :key="a.key" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2" @click="show.chest = a.key">
                <input type="color" :value="colorOf(a.key)" class="size-7 cursor-pointer rounded-full border-0 bg-transparent" @input="setColor(a.key, ($event.target as HTMLInputElement).value)" />
                <span class="flex-1 text-sm font-semibold">{{ a.label }}</span>
                <div class="rounded bg-[#17181c] p-1"><ChestMatrix :animation="a.key" :custom="chest.custom" :dot="3" :color="colorOf(a.key)" /></div>
              </label>
            </div>
          </div>
        </Card>

        <!-- Draw your own -->
        <Card v-show="tab === 'chest'" data-tab="chest" class="gap-5 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Brush class="size-5" /></span>
            <div>
              <h2 class="flex flex-wrap items-center gap-2 text-lg font-extrabold">Draw your own <SharedMark /></h2>
              <p class="text-sm text-muted-foreground">Paint chest animations dot by dot. Robots get them when you save; no re-flashing needed.</p>
            </div>
          </div>
          <ChestEditor v-model="chest.custom" :mono="chest.driver === 'max7219'" @play="(k) => (show.chest = k)" />
        </Card>
      </div>
    </div>

    <SaveBar :changed="changed" :save="saveAll" :undo="reset" />
  </div>
  <PageLoading v-else />
</template>

