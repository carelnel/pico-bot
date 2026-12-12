<script setup lang="ts">
// Draw your own chest animations: paint the 8x8 dots frame by frame. Saved with the chest settings,
// the robots get them in their config, so a new one shows up on the robot without re-flashing.
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Eraser, FlipHorizontal, Paintbrush, Plus, Trash2, Wand2 } from '@lucide/vue'
import type { ChestAnimation, CustomChestAnimation } from '~~/shared/chest'
import { chestAnimations, customToAnimation } from '~~/shared/chest'

const props = defineProps<{ mono?: boolean }>()
const list = defineModel<CustomChestAnimation[]>({ required: true })
const emit = defineEmits<{ play: [key: string] }>()

const MAX = 16
const blankFrame = () => Array.from({ length: 8 }, () => '........')
const selected = ref<string | null>(list.value[0]?.key ?? null)
const current = computed(() => list.value.find((a) => a.key === selected.value) ?? null)
const frameIndex = ref(0)
const frame = computed(() => current.value?.frames[frameIndex.value] ?? blankFrame())

function newAnimation() {
  if (list.value.length >= MAX) return
  const key = `custom-${Math.random().toString(36).slice(2, 8)}`
  list.value = [...list.value, { key, label: `My animation ${list.value.length + 1}`, color: '#ff4f8b', frameMs: 250, frames: [blankFrame()] }]
  selected.value = key
  frameIndex.value = 0
}
function removeAnimation() {
  if (!current.value) return
  list.value = list.value.filter((a) => a.key !== selected.value)
  selected.value = list.value[0]?.key ?? null
  frameIndex.value = 0
}
function update(patch: Partial<CustomChestAnimation>) {
  list.value = list.value.map((a) => (a.key === selected.value ? { ...a, ...patch } : a))
}
function setFrames(frames: string[][]) {
  update({ frames })
  frameIndex.value = Math.min(frameIndex.value, frames.length - 1)
}
function setFrame(rows: string[]) {
  if (!current.value) return
  setFrames(current.value.frames.map((f, i) => (i === frameIndex.value ? rows : f)))
}

// Painting: the first dot pressed decides whether a drag lights dots or clears them.
const painting = ref<boolean | null>(null)
function dot(r: number, c: number, on: boolean) {
  const rows = [...frame.value]
  const row = rows[r]!.split('')
  if ((row[c] === '#') === on) return
  row[c] = on ? '#' : '.'
  rows[r] = row.join('')
  setFrame(rows)
}
function down(r: number, c: number) {
  painting.value = frame.value[r]![c] !== '#'
  dot(r, c, painting.value)
}
function enter(r: number, c: number) {
  if (painting.value !== null) dot(r, c, painting.value)
}
const stop = () => (painting.value = null)
onMounted(() => window.addEventListener('pointerup', stop))
onBeforeUnmount(() => window.removeEventListener('pointerup', stop))

function shift(dx: number, dy: number) {
  const f = frame.value
  setFrame(Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => f[r - dy]?.[c - dx] ?? '.').join('')))
}
const invert = () => setFrame(frame.value.map((row) => row.replace(/[.#]/g, (ch) => (ch === '#' ? '.' : '#'))))
const mirror = () => setFrame(frame.value.map((row) => row.split('').reverse().join('')))
const clear = () => setFrame(blankFrame())

function addFrame() {
  if (!current.value || current.value.frames.length >= 24) return
  const frames = [...current.value.frames]
  frames.splice(frameIndex.value + 1, 0, [...frame.value])
  setFrames(frames)
  frameIndex.value++
}
function removeFrame(i: number) {
  if (!current.value || current.value.frames.length <= 1) return
  setFrames(current.value.frames.filter((_, k) => k !== i))
}
const startFrom = ref('')
function copyFrom(key: string) {
  const a = chestAnimations.find((x) => x.key === key)
  if (!a || !current.value) return
  update({ frames: a.frames.slice(0, 24).map((f) => [...f]), frameMs: Array.isArray(a.frameMs) ? Math.round(a.frameMs.reduce((s, v) => s + v, 0) / a.frameMs.length) : a.frameMs })
  frameIndex.value = 0
  startFrom.value = ''
}

const preview = computed<ChestAnimation | null>(() => (current.value ? customToAnimation(current.value) : null))
const lit = computed(() => (props.mono ? '#ff3b30' : current.value?.color ?? '#ff4f8b'))
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap gap-2">
      <button
        v-for="a in list"
        :key="a.key"
        type="button"
        class="flex items-center gap-2 rounded-2xl border px-2 py-1.5 text-xs font-bold transition-all hover:border-primary/60"
        :class="selected === a.key && 'border-primary bg-primary/10 ring-2 ring-primary/30'"
        @click="(selected = a.key), (frameIndex = 0), emit('play', a.key)"
      >
        <span class="rounded-md bg-[#17181c] p-1"><ChestMatrix :play="customToAnimation(a)" :dot="3" :mono="mono" /></span>
        {{ a.label }}
      </button>
      <button v-if="list.length < MAX" type="button" class="flex items-center gap-1.5 rounded-2xl border border-dashed px-3 py-1.5 text-xs font-bold text-muted-foreground hover:border-primary/60 hover:text-foreground" @click="newAnimation">
        <Plus class="size-4" /> Draw a new one
      </button>
    </div>

    <p v-if="!current" class="rounded-2xl bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">Draw your own animation: a name, a heart, a pet, anything that fits in 8 by 8 dots. It plays on the robot as soon as you save.</p>

    <div v-else class="grid gap-5 md:grid-cols-[auto_1fr]">
      <!-- Canvas -->
      <div class="space-y-3">
        <div class="inline-block touch-none rounded-2xl bg-[#17181c] p-3 select-none" @pointerleave="stop">
          <div class="grid grid-cols-8 gap-1.5">
            <template v-for="(row, r) in frame" :key="r">
              <button
                v-for="(ch, c) in row.split('')"
                :key="`${r}-${c}`"
                type="button"
                class="size-7 rounded-full transition-[background-color,box-shadow] duration-75 sm:size-8"
                :style="{ background: ch === '#' ? lit : '#2b2d33', boxShadow: ch === '#' ? `0 0 10px ${lit}` : 'inset 0 1px 2px rgb(0 0 0 / 0.5)' }"
                :aria-label="`Row ${r + 1}, column ${c + 1}: ${ch === '#' ? 'on' : 'off'}`"
                @pointerdown.prevent="down(r, c)"
                @pointerenter="enter(r, c)"
              />
            </template>
          </div>
        </div>
        <div class="flex flex-wrap gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Move left" @click="shift(-1, 0)"><ArrowLeft /></Button>
          <Button variant="outline" size="icon-sm" aria-label="Move up" @click="shift(0, -1)"><ArrowUp /></Button>
          <Button variant="outline" size="icon-sm" aria-label="Move down" @click="shift(0, 1)"><ArrowDown /></Button>
          <Button variant="outline" size="icon-sm" aria-label="Move right" @click="shift(1, 0)"><ArrowRight /></Button>
          <Button variant="outline" size="icon-sm" aria-label="Mirror" title="Mirror" @click="mirror"><FlipHorizontal /></Button>
          <Button variant="outline" size="icon-sm" aria-label="Invert" title="Invert" @click="invert"><Paintbrush /></Button>
          <Button variant="outline" size="icon-sm" aria-label="Clear" title="Clear" @click="clear"><Eraser /></Button>
        </div>
      </div>

      <!-- Details -->
      <div class="min-w-0 space-y-4">
        <div class="flex items-start gap-4">
          <div class="rounded-xl bg-[#17181c] p-2"><ChestMatrix :play="preview" :dot="7" :mono="mono" /></div>
          <div class="min-w-0 flex-1 space-y-3">
            <Input :model-value="current.label" maxlength="24" placeholder="Name" @update:model-value="(v) => update({ label: String(v) })" />
            <div v-if="!mono" class="flex items-center gap-2"><input type="color" :value="current.color" class="size-8 cursor-pointer rounded-full border-0 bg-transparent" @input="update({ color: ($event.target as HTMLInputElement).value })" /><span class="text-xs text-muted-foreground">Colour on a WS2812 panel</span></div>
          </div>
        </div>
        <Field :label="`Speed: ${current.frameMs} ms a frame`">
          <input :value="current.frameMs" type="range" min="50" max="1500" step="10" class="w-full" @input="update({ frameMs: Number(($event.target as HTMLInputElement).value) })" />
        </Field>
        <div class="space-y-2">
          <p class="text-sm font-semibold">Frames <span class="font-normal text-muted-foreground">({{ current.frames.length }} of 24)</span></p>
          <div class="flex flex-wrap gap-2">
            <div v-for="(f, i) in current.frames" :key="i" class="group relative">
              <button type="button" class="rounded-lg border-2 bg-[#17181c] p-1" :class="i === frameIndex ? 'border-primary' : 'border-transparent'" :aria-label="`Frame ${i + 1}`" @click="frameIndex = i">
                <span class="grid grid-cols-8 gap-px">
                  <template v-for="(row, r) in f" :key="r"><span v-for="(ch, c) in row.split('')" :key="c" class="size-1 rounded-full" :style="{ background: ch === '#' ? lit : '#2b2d33' }" /></template>
                </span>
              </button>
              <button v-if="current.frames.length > 1" type="button" class="absolute -top-1.5 -right-1.5 hidden size-4 items-center justify-center rounded-full bg-destructive text-[10px] text-white group-hover:flex" aria-label="Delete frame" @click="removeFrame(i)">×</button>
            </div>
            <Button variant="outline" size="sm" class="h-auto rounded-lg" :disabled="current.frames.length >= 24" @click="addFrame"><Copy /> Add frame</Button>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2 border-t pt-4">
          <Select v-model="startFrom" class="w-auto" @change="copyFrom(startFrom)">
            <option value="">Start from a built-in…</option>
            <option v-for="a in chestAnimations.filter((x) => x.key !== 'off')" :key="a.key" :value="a.key">{{ a.label }}</option>
          </Select>
          <Wand2 class="size-4 text-muted-foreground" />
          <span class="flex-1" />
          <Button variant="ghost" size="sm" class="text-destructive" @click="removeAnimation"><Trash2 /> Delete animation</Button>
        </div>
      </div>
    </div>
  </div>
</template>
