<script setup lang="ts">
// The little sounds for "I'm listening", "I heard you" and "I heard nothing" (shared/tones.ts).
import { BellRing, Play } from '@lucide/vue'
import { playNotes } from '~/lib/chime'
import type { ToneMoment, ToneSettings } from '~~/shared/tones'
import { toneMoments, toneNotes, toneSets } from '~~/shared/tones'
import { chimeMs } from '~~/shared/startup'

const tones = defineModel<ToneSettings>({ required: true })
defineProps<{ /** Its voice ends with a beep of its own, which is no sign that it listens. */ closingBeep?: boolean }>()

const moments: Record<ToneMoment, { label: string; hint: string }> = {
  start: { label: 'It starts listening', hint: 'Go ahead: speak after this one. In a conversation it sounds again after every answer.' },
  heard: { label: 'It heard you', hint: 'You stopped talking and it is working on an answer.' },
  nothing: { label: 'It heard nothing', hint: 'Nobody spoke, so it stopped listening. This takes the place of "I didn\'t catch that".' },
}

const stops: (() => void)[] = []
const quiet = () => stops.splice(0).forEach((stop) => stop())
onBeforeUnmount(quiet)
// (At a middling volume: how loud the robot itself is says little about this computer.)
function hear(moment: ToneMoment) {
  quiet()
  stops.push(playNotes(toneNotes(tones.value, moment), 80))
}
/** Those that are switched on, one after the other. */
function hearAll(set = tones.value.set) {
  quiet()
  tones.value.set = set
  let at = 0
  for (const moment of toneMoments) {
    if (!tones.value[moment]) continue
    const notes = toneNotes(tones.value, moment)
    stops.push(playNotes(notes, 80, at))
    at += chimeMs({ notes }) + 650
  }
}
</script>

<template>
  <Card id="listening-tones" class="gap-5 px-6">
    <div class="flex flex-wrap items-center gap-3">
      <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><BellRing class="size-5" /></span>
      <div class="min-w-0 flex-1 basis-64">
        <h2 class="text-lg font-extrabold">Listening tones</h2>
        <p class="text-sm text-muted-foreground">Like on a two-way radio: you hear when it is your turn, and when it has stopped listening. A real robot needs its next update for these; the virtual robot has them now.</p>
      </div>
    </div>
    <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-5" role="group" aria-label="Which sounds">
      <button
        v-for="s in toneSets"
        :key="s.key"
        type="button"
        class="rounded-xl border px-3 py-3 text-left transition-colors"
        :class="tones.set === s.key ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'"
        :aria-pressed="tones.set === s.key"
        @click="hearAll(s.key as ToneSettings['set'])"
      >
        <span class="block text-sm font-bold">{{ s.label }}</span>
        <span class="block text-xs text-muted-foreground">{{ s.blurb }}</span>
      </button>
    </div>
    <div class="grid gap-3 lg:grid-cols-3">
      <div v-for="m in toneMoments" :key="m" class="flex items-start gap-3 rounded-2xl border bg-background/40 p-4">
        <Button size="icon" variant="outline" class="shrink-0 rounded-full" :aria-label="`Hear: ${moments[m].label}`" @click="hear(m)"><Play /></Button>
        <Field class="flex-1" :label="moments[m].label" :hint="moments[m].hint" inline><Switch v-model="tones[m]" /></Field>
      </div>
    </div>
    <div class="grid gap-x-8 gap-y-5 lg:grid-cols-2">
      <Field :label="`Loudness: ${tones.volume}% of its voice`">
        <input v-model.number="tones.volume" type="range" min="10" max="100" step="5" class="w-full" @change="hear('start')" />
      </Field>
      <p class="self-center text-xs text-pretty text-muted-foreground">Silent while the robot is muted, on do not disturb or in a quiet hour.<template v-if="closingBeep"> Its voice effect also beeps after everything it says. That beep belongs to the voice and doesn't mean it is listening; you can switch it off under <b>Chirps and beeps</b> below.</template></p>
    </div>
  </Card>
</template>
