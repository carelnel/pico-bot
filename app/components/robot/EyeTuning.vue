<script setup lang="ts">
// The sliders on top of any face theme: how big the eyes are, how far apart and how round. The same
// numbers go to the robot, which does the same sums (firmware/face.py).
import { Eye, RotateCcw } from '@lucide/vue'
import { eyeTuning, themeRoundness } from '~~/shared/face'
import type { Settings } from '~~/shared/settings'

const face = defineModel<Settings['face']>({ required: true })
/** `touch`: a slider moved, so the preview had better show open eyes. */
const emit = defineEmits<{ touch: [] }>()

const round = computed({
  get: () => face.value.eyeRoundness ?? themeRoundness[face.value.theme],
  set: (v: number) => (face.value.eyeRoundness = v),
})
const roundWord = computed(() => {
  if (face.value.eyeRoundness === null) return 'as the theme draws them'
  if (face.value.theme === 'pixel') return round.value >= 67 ? 'corners well off' : round.value >= 34 ? 'corners off' : 'square'
  return round.value >= 95 ? 'oval' : round.value >= 70 ? 'pill' : round.value <= 10 ? 'square' : `${round.value}%`
})
const spaceWord = computed(() => (face.value.eyeSpacing === 0 ? 'normal' : `${Math.abs(face.value.eyeSpacing) * 2} pixels ${face.value.eyeSpacing > 0 ? 'further apart' : 'closer together'}`))
const tuned = computed(() => face.value.eyeSize !== 100 || face.value.eyeSpacing !== 0 || face.value.eyeRoundness !== null)
function reset() {
  Object.assign(face.value, { eyeSize: 100, eyeSpacing: 0, eyeRoundness: null })
  emit('touch')
}
</script>

<template>
  <Card class="gap-5 px-6">
    <div class="flex flex-wrap items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Eye class="size-5" /></span>
      <div class="min-w-40 flex-1">
        <h2 class="text-lg font-extrabold">Fine-tune the eyes</h2>
        <p class="text-sm text-muted-foreground">On top of any theme, and kept when you change theme.</p>
      </div>
      <Button v-if="tuned" variant="ghost" size="sm" @click="reset"><RotateCcw /> As the theme</Button>
    </div>
    <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      <Field :label="`Size: ${face.eyeSize}%`">
        <input v-model.number="face.eyeSize" type="range" :min="eyeTuning.size.min" :max="eyeTuning.size.max" :step="eyeTuning.size.step" class="w-full" aria-label="Eye size" @input="emit('touch')" />
      </Field>
      <Field :label="`Spacing: ${spaceWord}`">
        <input v-model.number="face.eyeSpacing" type="range" :min="eyeTuning.spacing.min" :max="eyeTuning.spacing.max" :step="eyeTuning.spacing.step" class="w-full" aria-label="Eye spacing" @input="emit('touch')" />
      </Field>
      <Field :label="`Roundness: ${roundWord}`" :hint="face.theme === 'pixel' ? 'The Pixel theme is made of blocks: its corners go in two steps.' : 'Square on the left, a pill further on, an oval on the right.'">
        <input v-model.number="round" type="range" :min="eyeTuning.roundness.min" :max="eyeTuning.roundness.max" :step="eyeTuning.roundness.step" class="w-full" aria-label="Eye roundness" @input="emit('touch')" />
      </Field>
    </div>
  </Card>
</template>
