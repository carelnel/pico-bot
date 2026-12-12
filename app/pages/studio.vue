<script setup lang="ts">
import { clone } from '~/lib/utils'
import { BrainCircuit, Save, Smile } from '@lucide/vue'
import { chestAnimations } from '~~/shared/chest'
import { expressions } from '~~/shared/face'
import type { Settings } from '~~/shared/settings'

const { settings, save } = useSettings()
const face = ref<Settings['face'] | null>(null)
const chest = ref<Settings['chest'] | null>(null)
watch(
  settings,
  (s) => {
    if (s && !face.value) {
      face.value = clone(s.face)
      chest.value = clone(s.chest)
    }
  },
  { immediate: true },
)

const show = reactive({ expression: 'neutral', chest: 'heartbeat', thinking: false })
watch(face, (f) => f && !show.thinking && (show.expression = show.expression || f.idleExpression), { once: true })

const changed = computed(() => settings.value && face.value && chest.value && (JSON.stringify(settings.value.face) !== JSON.stringify(face.value) || JSON.stringify(settings.value.chest) !== JSON.stringify(chest.value)))
async function saveAll() {
  if (!face.value || !chest.value) return
  await save('face', face.value, true)
  if (await save('chest', chest.value, true)) useToast().good('Saved. Your robots change their look within a few seconds.')
}
function colorOf(key: string) {
  return chest.value?.colors[key] ?? chestAnimations.find((a) => a.key === key)!.color
}
function setColor(key: string, value: string) {
  if (chest.value) chest.value.colors = { ...chest.value.colors, [key]: value }
}
</script>

<template>
  <div v-if="face && chest">
    <PageHeader eyebrow="Look & feel" title="Face & chest" subtitle="Design how every robot looks. The robot here moves exactly like the real one will.">
      <Button size="lg" class="rounded-xl" :disabled="!changed" @click="saveAll"><Save /> Save changes</Button>
    </PageHeader>

    <div class="grid gap-6 xl:grid-cols-[minmax(0,420px)_1fr]">
      <!-- Preview -->
      <div class="space-y-4 xl:sticky xl:top-8 xl:self-start">
        <Card class="hero-gradient items-center gap-4 px-6">
          <RobotPreview
            :size="300"
            :expression="show.expression"
            :chest="show.chest"
            :thinking="show.thinking"
            :eye-color="face.eyeColor"
            :bg-color="face.backgroundColor"
            :neural-color="face.neuralColor"
            :chest-color="colorOf(show.chest)"
            :mono="chest.driver === 'max7219'"
            :look-around="face.lookAround"
            :blink-every="face.blinkEverySeconds"
          />
          <p class="text-sm font-bold">{{ show.thinking ? 'Thinking…' : expressions.find((e) => e.key === show.expression)?.label }} · {{ chestAnimations.find((a) => a.key === show.chest)?.label }}</p>
        </Card>
        <Card class="gap-3 px-5 py-5">
          <p class="text-xs font-bold tracking-wider text-muted-foreground uppercase">Try a face</p>
          <div class="grid grid-cols-5 gap-2">
            <button
              v-for="e in expressions"
              :key="e.key"
              type="button"
              class="rounded-xl border p-1.5 transition-all hover:border-primary/60"
              :class="show.expression === e.key && !show.thinking && 'border-primary ring-2 ring-primary/30'"
              :title="e.label"
              @click="(show.expression = e.key), (show.thinking = false)"
            >
              <div class="aspect-square overflow-hidden rounded-full"><RobotFace :expression="e.key" :eye-color="face.eyeColor" :bg-color="face.backgroundColor" :look-around="false" :blink-every="0" /></div>
            </button>
          </div>
          <Button variant="outline" size="sm" class="rounded-xl" @click="show.thinking = !show.thinking"><BrainCircuit /> {{ show.thinking ? 'Stop thinking' : 'Show the AI thinking' }}</Button>
          <p class="mt-2 text-xs font-bold tracking-wider text-muted-foreground uppercase">Try a chest animation</p>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="a in chestAnimations"
              :key="a.key"
              type="button"
              class="rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
              :class="show.chest === a.key ? 'border-primary bg-primary text-primary-foreground' : 'hover:border-primary/60'"
              @click="show.chest = a.key"
            >
              {{ a.label }}
            </button>
          </div>
        </Card>
      </div>

      <!-- Settings -->
      <div class="min-w-0 space-y-6">
        <Card class="gap-6 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Smile class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">Face</h2>
              <p class="text-sm text-muted-foreground">The round GC9A01 screen.</p>
            </div>
          </div>
          <Field label="Eye colour"><ColorField v-model="face.eyeColor" /></Field>
          <Field label="Screen background" hint="Black looks best on these screens; a dark tint gives a softer glow.">
            <ColorField v-model="face.backgroundColor" :swatches="['#000000', '#0b0f18', '#101a2b', '#1a1026', '#0d1f1a']" />
          </Field>
          <div class="grid gap-6 sm:grid-cols-2">
            <Field label="Resting face" hint="What the robot looks like when nothing is happening.">
              <Select v-model="face.idleExpression" @change="show.expression = face.idleExpression">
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
          <div class="rounded-2xl border bg-background/40 p-4">
            <Field label="While the AI is thinking" hint="Shown between hearing you and answering (usually 2 to 5 seconds).">
              <Segmented
                v-model="face.thinkingStyle"
                :options="[
                  { value: 'neural', label: 'Neural network' },
                  { value: 'face', label: 'Thinking face' },
                ]"
                @update:model-value="show.thinking = face.thinkingStyle === 'neural'"
              />
            </Field>
            <Field v-if="face.thinkingStyle === 'neural'" label="Network colour" class="mt-4">
              <ColorField v-model="face.neuralColor" :swatches="['#ab77ff', '#93e3fb', '#7cf2c1', '#ffd166', '#ff8fab']" @update:model-value="show.thinking = true" />
            </Field>
          </div>
        </Card>

        <Card class="gap-6 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary">
              <span class="grid grid-cols-3 gap-0.5"><span v-for="i in 9" :key="i" class="size-1 rounded-full bg-current" /></span>
            </span>
            <div>
              <h2 class="text-lg font-extrabold">Chest</h2>
              <p class="text-sm text-muted-foreground">The 8x8 LED matrix.</p>
            </div>
          </div>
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
                <option v-for="a in chestAnimations" :key="a.key" :value="a.key">{{ a.label }}</option>
              </Select>
            </Field>
            <Field :label="`Brightness: ${chest.brightness}%`">
              <input v-model.number="chest.brightness" type="range" min="1" max="100" class="w-full" />
            </Field>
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
              <label v-for="a in chestAnimations.filter((a) => a.key !== 'off')" :key="a.key" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2" @click="show.chest = a.key">
                <input type="color" :value="colorOf(a.key)" class="size-7 cursor-pointer rounded-full border-0 bg-transparent" @input="setColor(a.key, ($event.target as HTMLInputElement).value)" />
                <span class="flex-1 text-sm font-semibold">{{ a.label }}</span>
                <div class="rounded bg-[#17181c] p-1"><ChestMatrix :animation="a.key" :dot="3" :color="colorOf(a.key)" /></div>
              </label>
            </div>
          </div>
        </Card>
      </div>
    </div>
  </div>
</template>
