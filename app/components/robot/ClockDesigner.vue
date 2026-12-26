<script setup lang="ts">
// A clock face of your own: every choice is a small clock that shows what it would look like. The
// robot draws the same shapes (firmware/clock.py: _own).
import type { ClockDesign, ClockPalette } from '~~/shared/clock'
import { clockDials, clockHands, clockNumbers, clockPalette, clockSeconds, clockSlots, clockWords, CLOCK_WORDS_MAX } from '~~/shared/clock'
import type { Settings } from '~~/shared/settings'

const clock = defineModel<Settings['clock']>({ required: true })
const props = defineProps<{ look: { eyeColor: string; backgroundColor: string; accentColor: string } }>()
const emit = defineEmits<{ touch: [] }>()

const own = computed(() => clock.value.own)
function set(part: Partial<ClockDesign>) {
  Object.assign(clock.value.own, part)
  emit('touch')
}
const colors = computed<ClockPalette>(() => clockPalette('own', clock.value.matchFace, props.look, own.value))
/** Ten past ten, as in every watch advert: the hands are clear of everything else. */
const at = { y: 2026, mo: 6, d: 12, h: 10, m: 9, s: 35, wd: 4 }
const rows = computed(() => [
  { part: 'dial' as const, label: 'Dial', list: clockDials },
  { part: 'hands' as const, label: 'Hands', list: clockHands },
  { part: 'numbers' as const, label: 'Numbers', list: clockNumbers },
  ...(clock.value.showSeconds ? [{ part: 'seconds' as const, label: 'Seconds', list: clockSeconds }] : []),
])
const preview = (part: Partial<ClockDesign>) => ({ hour24: clock.value.hour24, showSeconds: clock.value.showSeconds, showDate: true, own: { ...own.value, ...part } })
const words = computed(() => own.value.above === 'words' || own.value.below === 'words')
</script>

<template>
  <div class="space-y-5 rounded-2xl border bg-background/40 p-4">
    <div>
      <h3 class="font-extrabold">Make your own clock face</h3>
      <p class="text-sm text-muted-foreground">Tap the parts you like. The robot in the preview wears it straight away.</p>
    </div>
    <div v-for="row in rows" :key="row.part" class="space-y-2">
      <p :id="`own-${row.part}`" class="text-sm font-semibold">{{ row.label }}</p>
      <div class="grid grid-cols-3 gap-2 sm:grid-cols-6" role="radiogroup" :aria-labelledby="`own-${row.part}`">
        <button
          v-for="o in row.list"
          :key="o.key"
          type="button"
          role="radio"
          :aria-checked="own[row.part] === o.key"
          class="flex flex-col items-center gap-1.5 rounded-2xl border p-2 text-center transition-all hover:border-primary/60"
          :class="own[row.part] === o.key && 'border-primary bg-primary/10 ring-2 ring-primary/30'"
          @click="set({ [row.part]: o.key })"
        >
          <span class="block size-16 overflow-hidden rounded-full"><ClockFace face="own" :colors="colors" :options="preview({ [row.part]: o.key })" :at="at" still /></span>
          <span class="text-[11px] leading-tight font-bold">{{ o.label }}</span>
        </button>
      </div>
    </div>
    <div class="grid gap-4 sm:grid-cols-2">
      <Field label="Above the middle">
        <Select :model-value="own.above" @update:model-value="set({ above: $event as ClockDesign['above'] })"><option v-for="o in clockSlots" :key="o.key" :value="o.key">{{ o.label }}</option></Select>
      </Field>
      <Field label="Below the middle">
        <Select :model-value="own.below" @update:model-value="set({ below: $event as ClockDesign['below'] })"><option v-for="o in clockSlots" :key="o.key" :value="o.key">{{ o.label }}</option></Select>
      </Field>
      <Field v-if="words" label="Your words" :hint="`Up to ${CLOCK_WORDS_MAX} letters or figures, shown as capitals.`" class="sm:col-span-2">
        <Input :model-value="own.words" :maxlength="CLOCK_WORDS_MAX" placeholder="HELLO" @update:model-value="set({ words: clockWords(String($event)) })" />
      </Field>
    </div>
    <div v-if="!clock.matchFace" class="grid gap-4 sm:grid-cols-2">
      <Field label="Background"><ColorField :model-value="own.colors.bg" :swatches="['#000000', '#0b0f18', '#141a22', '#1b1030', '#0d1f1a', '#f4efe6']" @update:model-value="set({ colors: { ...own.colors, bg: $event! } })" /></Field>
      <Field label="Hands and numbers"><ColorField :model-value="own.colors.fg" :swatches="['#eef2f8', '#f1dfb8', '#93e3fb', '#7cf2c1', '#c3a6ff', '#2d2a32']" @update:model-value="set({ colors: { ...own.colors, fg: $event! } })" /></Field>
      <Field label="Seconds and date"><ColorField :model-value="own.colors.accent" :swatches="['#ffb547', '#ff5a5f', '#ff7a45', '#ff6b9a', '#7cc4ff', '#7dff6a']" @update:model-value="set({ colors: { ...own.colors, accent: $event! } })" /></Field>
    </div>
    <p v-else class="text-xs text-muted-foreground">It wears the face's colours. Choose "The clock's own" under Colours to pick others.</p>
  </div>
</template>
