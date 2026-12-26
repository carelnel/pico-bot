<script setup lang="ts">
// Whether the robot draws something along with its answers: a die, a coin, tonight's moon.
import { Dices } from '@lucide/vue'
import type { FaceLook } from '~~/shared/face'
import type { Settings } from '~~/shared/settings'
import type { Sketch } from '~~/shared/sketch'
import { sketches } from '~~/shared/sketch'

const face = defineModel<Settings['face']>({ required: true })
defineProps<{ look: Partial<FaceLook> }>()
/** One of each, with what to say for it. */
const samples: { key: string; label: string; say: string; sketch: Sketch }[] = [
  { key: 'dice', label: 'A die', say: 'Roll a dice', sketch: sketches.dice(5).sketch! },
  { key: 'coin', label: 'A coin', say: 'Flip a coin', sketch: sketches.coin(true).sketch! },
  { key: 'hand', label: 'Rock, paper, scissors', say: 'Rock!', sketch: sketches.hand('scissors').sketch! },
  { key: 'ball', label: 'Magic eight ball', say: 'Magic eight ball, will it work?', sketch: sketches.ball('Signs point to yes.').sketch! },
  { key: 'guess', label: 'Guess the number', say: 'Let\'s play guess the number', sketch: sketches.guess(50, 1).sketch! },
  { key: 'number', label: 'A number', say: 'Pick a number between 1 and 100', sketch: sketches.number(42)!.sketch! },
  { key: 'score', label: 'Quiz score', say: 'Quiz me', sketch: sketches.score(3, 5, true)!.sketch! },
  { key: 'days', label: 'Days until', say: 'How many days until Christmas?', sketch: sketches.days(24, 'Christmas')!.sketch! },
  { key: 'sun', label: 'Sunrise and sunset', say: 'When is sunset?', sketch: sketches.sun(1000, 330, 1130, 'Sunset', '18:50').sketch! },
  { key: 'moon', label: 'The moon', say: 'What\'s the moon doing?', sketch: sketches.moon(0.62, 86, false).sketch! },
  { key: 'clock', label: 'The time elsewhere', say: 'What time is it in Tokyo?', sketch: sketches.clock(1330, 'Tokyo', '22:10').sketch! },
  { key: 'water', label: 'Glasses of water', say: 'I drank a glass of water', sketch: sketches.water(5, 4)!.sketch! },
  { key: 'alarm', label: 'An alarm', say: 'Set an alarm for 7 am', sketch: sketches.alarm('7:00', '').sketch! },
]
const picked = ref('dice')
const times = ref(0)
const sample = computed(() => samples.find((s) => s.key === picked.value)!)
</script>

<template>
  <Card class="gap-5 px-6">
    <div class="flex items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Dices class="size-5" /></span>
      <div class="min-w-0 flex-1">
        <h2 class="text-lg font-extrabold">Drawings with its answers</h2>
        <p class="text-sm text-muted-foreground">A die that tumbles, a coin that lands, tonight's moon: on its face while it tells you.</p>
      </div>
      <Switch v-model="face.sketches" aria-label="Drawings with its answers" />
    </div>
    <div class="flex flex-wrap items-center gap-6">
      <button type="button" class="mx-auto size-40 shrink-0 cursor-pointer overflow-hidden rounded-full ring-4 ring-[#3a3a42]/60" :class="!face.sketches && 'opacity-40'" aria-label="Play it again" @click="times++">
        <SketchFace :key="`${picked}${times}`" :sketch="sample.sketch" :look="look" />
      </button>
      <div class="min-w-52 flex-1 space-y-3">
        <div class="flex flex-wrap gap-1.5" role="group" aria-label="Which one to look at">
          <button v-for="s in samples" :key="s.key" type="button" class="rounded-full border px-3 py-1.5 text-xs font-semibold transition" :class="picked === s.key ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground'" :aria-pressed="picked === s.key" @click="picked = s.key">{{ s.label }}</button>
        </div>
        <p class="text-sm">Say <span class="font-semibold">"{{ sample.say }}"</span></p>
      </div>
    </div>
  </Card>
</template>
