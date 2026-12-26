<script setup lang="ts">
// The whole robot as in the design mockups: round face in a soft square head, neck, body with the
// 8x8 chest matrix, stubby arms and feet. The arms move for gestures, like the two servos would;
// the head stays still (there is no head servo).
import type { ScreenCard } from '~~/shared/card'
import type { ChestAnimation, CustomChestAnimation } from '~~/shared/chest'
import type { ClockOptions, ClockPalette } from '~~/shared/clock'
import type { FaceLook } from '~~/shared/face'
import type { RobotWeather } from '~~/shared/weather'
import { shellColor } from '~~/shared/shell'
import { startupTimeline } from '~~/shared/startup'
import type { ArmStep } from '~~/shared/moves'
import { armMoves, armsAfter, armsAt as armsWhen, TALK_BEAT_GAP_MS, TALK_BEAT_LEVEL, talkBeats } from '~~/shared/moves'
import { pretendVoice } from '~~/shared/life'
import { reaction } from '~~/shared/reactions'
import type { PlayingCard } from '~~/shared/playing'
import type { TickerCard } from '~~/shared/ticker'

const props = withDefaults(
  defineProps<{
    expression?: string
    chest?: string
    thinking?: boolean
    text?: string[] | null
    /** Something it was asked for, in big letters in place of its eyes (shared/card.ts). */
    card?: ScreenCard | null
    look?: Partial<FaceLook> | null
    /** The colour of the printed body: a key from shared/shell.ts. */
    shell?: string | null
    chestColor?: string | null
    /** Drawn chest animations not saved yet (the studio). */
    chestCustom?: CustomChestAnimation[] | null
    /** Unsaved "temperature after the icon" for the chest's Current weather (the studio). */
    chestWeatherTemp?: boolean | null
    mono?: boolean
    gesture?: string | null
    lookAround?: boolean
    blinkEvery?: number
    size?: number
    offline?: boolean
    /** Show this clock face on the screen instead of the eyes. */
    clock?: { face: string; colors: ClockPalette; options: ClockOptions; timeZone?: string; weather?: RobotWeather | null } | null
    /** Change this number to play the power-on show (shared/startup.ts) once. */
    startup?: number
    /** It is talking: the mouth, the chest's bars and (now and then) an arm follow a pretend voice. */
    speaking?: boolean
    /** It is listening, and hears something. */
    hearing?: boolean
    /** The face setting "its mouth moves when it talks", and Movement's "arms move while it talks". */
    talkingMouth?: boolean
    talkWithArms?: boolean
    /** A seasonal look to wear (a key from shared/seasons.ts). */
    season?: string | null
    /** The virtual robot: frames the server drew for the chest, instead of a named animation. */
    chestPlay?: ChestAnimation | null
    /** The virtual robot: arms moved to exact angles (degrees above rest); change `n` to move them. */
    armsAt?: { left: number | null; right: number | null; n: number } | null
    /** The virtual robot: how bright the screen and the chest are, 0 to 100 (as the robot's own settings say). */
    brightness?: number | null
    chestBrightness?: number | null
    /** The virtual robot: built without chest lights. */
    noChest?: boolean
    /** The virtual robot: the volume ring over the face, while its knob is turned. */
    volume?: { level: number; muted: boolean } | null
    /** Nothing on the screen or chest: switched off. */
    dark?: boolean
    /** The virtual robot: the chest shows exactly `chest`, also while it talks (a story's drawing) or listens. */
    chestOwn?: boolean
    /** The virtual robot: the speed test's dial on its face. */
    speed?: { mbps: number; caption: string; uploading: boolean; figure?: string; result: { down: string; up: string; ping: string } | null } | null
    /** A picture on its face instead of the eyes: its id in the library, or its dots. */
    picture?: string | Uint8Array | null
    /** The song on its face, and the moment it began. */
    song?: { card: PlayingCard; began: number } | null
    /** The stopwatch, a timer or the like on its face, and the moment it began. */
    ticker?: { card: TickerCard; began: number } | null
  }>(),
  { expression: 'neutral', chest: 'heartbeat', thinking: false, text: null, card: null, look: null, shell: null, chestColor: null, chestCustom: null, chestWeatherTemp: null, mono: false, gesture: null, lookAround: true, blinkEvery: 4, size: 320, offline: false, clock: null, startup: 0, speaking: false, hearing: false, talkingMouth: true, talkWithArms: true, season: null, chestPlay: null, armsAt: null, brightness: null, chestBrightness: null, noChest: false, volume: null, dark: false, chestOwn: false, speed: null, picture: null, song: null, ticker: null },
)
const emit = defineEmits<{ startupDone: [] }>()

// The arms: the same steps the servos play (shared/moves.ts), in percent of the way from rest to up,
// worked out for each frame with the sum the firmware uses.
const arms = reactive({ left: 0, right: 0 })
let steps: ArmStep[] | null = null
let from: [number, number] = [0, 0]
let began = 0
let raf = 0
let beatAt = 0
const face = useTemplateRef<{ move: (name: string) => void; life: { talk: number; heard: number; t: number } }>('face')
/** What the voice is doing right now, for the face (0..255) and the chest (the mouth's opening, 0..4). */
const voice = ref<number | null>(null)
const mouth = ref<number | null>(null)
const heard = ref<number | null>(null)

function play(name: string | null | undefined) {
  const list = name ? armMoves[name as keyof typeof armMoves] : undefined
  if (list) run(list)
}
function run(list: ArmStep[]) {
  from = [arms.left, arms.right]
  steps = list
  began = performance.now()
  wake()
}
function wake() {
  if (!raf && import.meta.client) raf = requestAnimationFrame(frame)
}
function frame(now: number) {
  raf = 0
  if (steps) {
    const at = armsWhen(steps, Math.round(now - began), from)
    const [l, r] = at ?? armsAfter(steps, from)
    Object.assign(arms, { left: l, right: r })
    if (!at) steps = null
  }
  if (props.speaking) {
    const level = pretendVoice(Math.round(now))
    voice.value = level
    mouth.value = Math.max(0, face.value?.life.talk ?? 0)
    // A small lift of an arm on a word it leans on, as the robot does.
    if (props.talkWithArms && !steps && level >= TALK_BEAT_LEVEL && now - beatAt > TALK_BEAT_GAP_MS) {
      beatAt = now
      run(talkBeats[Math.floor(Math.random() * talkBeats.length)]!)
    }
  } else if (props.hearing) {
    if (face.value) heard.value = face.value.life.heard
    listenLevel.value = pretendVoice(Math.round(now * 0.7))
  }
  if (steps || props.speaking || props.hearing) raf = requestAnimationFrame(frame)
}
const listenLevel = ref<number | null>(null)
watch(
  () => [props.speaking, props.hearing],
  ([s, h]) => {
    if (!s) voice.value = mouth.value = null
    if (!h) heard.value = listenLevel.value = null
    if (s || h) wake()
  },
  { immediate: true },
)
watch(() => props.gesture, play)
watch(
  () => props.armsAt?.n,
  () => {
    const a = props.armsAt
    if (!a) return
    // Degrees above rest become the share of the way from rest to up that the arms are drawn in
    // (with the usual 20 and 110 degrees for rest and up).
    const share = (deg: number | null) => (deg === null ? null : Math.round((deg * 100) / 90))
    run([[share(a.left), share(a.right), 400]])
  },
)
// A dim backlight is a darker screen: 100 is as drawn, the lowest setting still shows a faint face.
const screenShade = computed(() => (props.dark ? 1 : props.brightness === null ? 0 : Math.min(0.82, (1 - Math.max(0, Math.min(100, props.brightness)) / 100) * 0.85)))
const chestGlow = computed(() => (props.chestBrightness === null ? 1 : 0.35 + 0.65 * Math.min(1, Math.max(0, props.chestBrightness) / 60)))

// A reaction (shared/reactions.ts): the face, the chest and the arms together, then back to how it was.
const scene = reactive({ on: false, expression: null as string | null, chest: null as string | null, slow: 256 })
let sceneTimers: ReturnType<typeof setTimeout>[] = []
function stopScene() {
  for (const t of sceneTimers) clearTimeout(t)
  sceneTimers = []
  if (scene.on) Object.assign(scene, { on: false, expression: null, chest: null, slow: 256 })
}
function react(name: string) {
  const r = reaction(name)
  if (!r) return
  stopScene()
  scene.on = true
  for (const s of r.steps)
    sceneTimers.push(
      setTimeout(() => {
        if (s.face) Object.assign(scene, { expression: s.face, slow: s.slow ?? 256 })
        if (s.chest) scene.chest = s.chest
        if (s.gesture) play(s.gesture)
        if (s.eyes) face.value?.move(s.eyes)
      }, s.at),
    )
  sceneTimers.push(
    setTimeout(() => {
      stopScene()
      // Arms left up or down by the scene go back to rest, as on the robot.
      if (arms.left || arms.right) play('center')
    }, r.ms),
  )
}
/** A nod, a shake, a roll of the eyes. */
function eyes(name: string) {
  face.value?.move(name)
}
watch(() => [props.expression, props.chest], stopScene)
defineExpose({ play, react, eyes, still: stopScene })
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  stopScene()
})
// The power-on show: the startup screen, then happy eyes, with the chest's own startup animation.
const bootT = ref(-1)
let bootRaf = 0
watch(
  () => props.startup,
  (n) => {
    cancelAnimationFrame(bootRaf)
    if (!n) {
      bootT.value = -1
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      bootT.value = now - start
      if (bootT.value >= startupTimeline.end) {
        bootT.value = -1
        emit('startupDone')
        return
      }
      bootRaf = requestAnimationFrame(step)
    }
    bootT.value = 0
    bootRaf = requestAnimationFrame(step)
  },
)
onBeforeUnmount(() => cancelAnimationFrame(bootRaf))
const booting = computed(() => bootT.value >= 0)

const scale = computed(() => props.size / 320)
const shellC = computed(() => shellColor(props.shell))
const glowColor = computed(() => props.look?.eyeColor || '#93e3fb')
</script>

<template>
  <div class="relative select-none" :style="{ width: `${size}px`, height: `${size * 1.18}px` }">
    <div
      class="absolute top-0 left-0 origin-top-left"
      :style="{ width: '320px', height: '378px', transform: `scale(${scale})`, '--hi': shellC.hi, '--lo': shellC.lo, '--edge': shellC.edge, '--joint': shellC.joint }" :class="offline && 'opacity-60 grayscale-[0.4]'">
      <!-- base shadow -->
      <div class="absolute bottom-0 left-1/2 h-4 w-[210px] -translate-x-1/2 rounded-full bg-black/25 blur-[2px] dark:bg-black/50" />
      <!-- feet -->
      <div class="absolute bottom-3 left-[92px] h-8 w-[60px] rounded-xl bg-(--joint)" />
      <div class="absolute bottom-3 left-[168px] h-8 w-[60px] rounded-xl bg-(--joint)" />
      <!-- arms -->
      <div
        class="absolute top-[212px] left-[34px] h-[100px] w-[40px] origin-[20px_14px] rounded-full border-2 border-(--edge) bg-gradient-to-b from-(--hi) to-(--lo) will-change-transform"
        :style="{ transform: `rotate(${16 + arms.left * 0.85}deg)` }"
      />
      <div
        class="absolute top-[212px] right-[34px] h-[100px] w-[40px] origin-[20px_14px] rounded-full border-2 border-(--edge) bg-gradient-to-b from-(--hi) to-(--lo) will-change-transform"
        :style="{ transform: `rotate(${-16 - arms.right * 0.85}deg)` }"
      />
      <!-- body -->
      <div class="absolute top-[196px] left-1/2 h-[140px] w-[150px] -translate-x-1/2 rounded-[34px] border-2 border-(--edge) bg-gradient-to-b from-(--hi) to-(--lo) shadow-[inset_0_-8px_16px_rgb(0_0_0/0.12)]">
        <div class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-[#505058] bg-[#17181c] p-[9px] shadow-inner">
          <ChestMatrix v-if="!noChest" :animation="booting ? 'startup' : (scene.chest ?? (chestOwn ? chest : speaking ? 'speaking' : hearing ? 'listening' : chest))" :play="booting || scene.chest ? null : chestPlay" :voice="mouth" :heard="heard" :color="booting || scene.chest || (!chestOwn && (speaking || hearing)) ? null : chestColor" :custom="chestCustom" :weather-temp="chestWeatherTemp" :mono="mono" :dot="10" :style="{ opacity: dark ? 0 : chestGlow }" />
          <div v-else class="size-[122px] rounded-md bg-[#101114]" />
        </div>
      </div>
      <!-- neck -->
      <div class="absolute top-[176px] left-1/2 h-6 w-[40px] -translate-x-1/2 rounded-md bg-(--joint)" />
      <!-- head -->
      <div
        class="absolute top-0 left-1/2 h-[180px] w-[176px] -translate-x-1/2 rounded-[48px] border-2 border-(--edge) bg-gradient-to-b from-(--hi) to-(--lo) shadow-[inset_0_-10px_20px_rgb(0_0_0/0.12)]"
      >
        <div class="absolute top-1/2 left-1/2 size-[146px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full ring-4 ring-[#3a3a42]/60" :style="{ boxShadow: `0 0 24px -6px ${glowColor}66` }">
          <VolumeRing v-if="volume && !booting" :level="volume.level" :muted="volume.muted" :look="look" />
          <StartupFace v-else-if="booting && bootT < startupTimeline.hello" :t="bootT" :look="look" />
          <div v-else-if="speed && !booting" class="size-full">
            <SpeedDial v-if="!speed.result" class="size-full" :mbps="speed.mbps" :caption="speed.caption" :figure="speed.figure" :uploading="speed.uploading" :fg="look?.eyeColor" :bg="look?.backgroundColor" :accent="look?.accentColor" label="The speed test's dial" />
            <div v-else class="flex size-full flex-col items-center justify-center gap-0.5 text-center font-mono font-bold" :style="{ background: look?.backgroundColor || '#0b0f18', color: look?.eyeColor || '#93e3fb' }">
              <span class="text-[9px] tracking-widest opacity-60">DOWN</span>
              <span class="text-xl leading-none">{{ speed.result.down }}</span>
              <span class="mt-1 text-[9px] tracking-widest opacity-60">UP</span>
              <span class="text-base leading-none" :style="{ color: look?.accentColor || '#ff6b9a' }">{{ speed.result.up }}</span>
              <span class="mt-1 text-[9px] tracking-widest opacity-60">{{ speed.result.ping }}</span>
            </div>
          </div>
          <PictureFace v-else-if="picture && !booting" :id="typeof picture === 'string' ? picture : undefined" :dots="typeof picture === 'string' ? null : picture" label="The picture on its face" />
          <SketchFace v-else-if="card?.sketch && !booting" :sketch="card.sketch" :look="look" />
          <TickerFace v-else-if="ticker && !booting" :card="ticker.card" :began="ticker.began" :look="look" />
          <PlayingFace v-else-if="song && !booting" :card="song.card" :began="song.began" :look="look" />
          <ClockFace v-else-if="clock && !booting" :face="clock.face" :colors="clock.colors" :options="clock.options" :time-zone="clock.timeZone" :weather="clock.weather" />
          <RobotFace
            v-else
            ref="face"
            :expression="booting ? 'happy' : (scene.expression ?? expression)"
            :slow="scene.slow"
            :speaking="speaking && !booting"
            :level="voice"
            :hearing="listenLevel"
            :talking-mouth="talkingMouth"
            :season="season"
            :thinking="thinking && !booting"
            :text="booting ? null : text"
            :card="booting ? null : card"
            :look="look"
            :look-around="lookAround"
            :blink-every="blinkEvery"
          />
          <div v-if="screenShade > 0" class="pointer-events-none absolute inset-0 bg-black transition-opacity duration-500" :style="{ opacity: screenShade }" />
        </div>
      </div>
    </div>
  </div>
</template>
