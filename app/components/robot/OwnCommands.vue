<script setup lang="ts">
import { CalendarClock, ChevronDown, ChevronUp, Plus, Trash2, Wand2, X } from '@lucide/vue'
import { allChestAnimations } from '~~/shared/chest'
import { commandGroups, voiceCommands } from '~~/shared/commands'
import { expressions, gestures } from '~~/shared/face'
import type { OwnCommand } from '~~/shared/settings'
import { soundModes } from '~~/shared/settings'
import type { Step, StepKind } from '~~/shared/steps'
import { MAX_STEPS, dayNames, routineIdeas, scheduleWords, stepKinds, stepMissing, withSteps } from '~~/shared/steps'
import { clone } from '~/lib/utils'

/** The commands people make up themselves: what you say, what it answers, and the steps it takes. */
defineOptions({ inheritAttrs: false })
/** `hidden`: on a tab that isn't open. What is unsaved here keeps its bar at the bottom of the screen. */
defineProps<{ hidden?: boolean }>()
const emit = defineEmits<{ saved: [] }>()
const { settings, save } = useSettings()
const { robots } = useRobots()

const own = ref<OwnCommand[]>([])
const ownSaved = ref('[]')
watch(settings, (s) => {
  if (!s || ownSaved.value !== '[]') return
  // One from before there were steps shows its web address as its first step.
  own.value = clone(s.own.commands).map(withSteps)
  ownSaved.value = JSON.stringify(own.value)
}, { immediate: true })
const changed = computed(() => JSON.stringify(own.value) !== ownSaved.value)
const drawings = computed(() => allChestAnimations(settings.value?.chest.custom ?? []).filter((a) => a.key !== 'startup'))

const phrasesOf = (c: OwnCommand) => c.phrases.join(', ')
function setPhrases(c: OwnCommand, text: string) {
  c.phrases = text.split(/[,\n]/).map((p) => p.trim()).filter(Boolean).slice(0, 6)
}
const list = ref<HTMLElement>()
async function add(from: Partial<OwnCommand> = {}) {
  own.value.push({ id: Math.random().toString(36).slice(2, 10), phrases: [], reply: '', expression: 'happy', chest: 'check', gesture: 'none', url: '', method: 'GET', body: '', failed: '', steps: [], at: '', days: [], robot: '', ...clone(from) })
  await nextTick()
  const card = list.value?.querySelector<HTMLElement>('[data-own]:last-of-type')
  card?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  card?.querySelector<HTMLInputElement>(from.phrases?.length ? '[data-answer] input' : 'input')?.focus({ preventScroll: true })
}
const ideas = computed(() => routineIdeas.filter((i) => !own.value.some((c) => c.phrases.includes(i.phrases[0]!))))
const addIdea = ({ phrases, reply, expression, chest, gesture, steps }: (typeof routineIdeas)[number]) => add({ phrases, reply, expression, chest, gesture, steps })
defineExpose({ add })

// --- steps
const kindOf = (s: Step) => stepKinds.find((k) => k.key === s.do)!
function addStep(c: OwnCommand, key: string) {
  const kind = stepKinds.find((k) => k.key === (key as StepKind))
  if (kind && c.steps.length < MAX_STEPS) c.steps.push(kind.make())
}
function move(c: OwnCommand, i: number, by: number) {
  const [s] = c.steps.splice(i, 1)
  c.steps.splice(i + by, 0, s!)
}
// What it can be asked, to pick from: the ones that need nothing filled in and don't change who or what it is.
const notAsked = ['repeat', 'help', 'switch', 'false_wake', 'show_off', 'stop', 'sleep', 'update_self', 'snooze', 'guess_start']
const askable = commandGroups.map((g) => [g, voiceCommands.filter((c) => c.group === g && !notAsked.includes(c.key))] as const).filter(([g, l]) => g !== 'Chat' && l.length)
const isListed = (text: string) => askable.some(([, l]) => l.some((c) => c.examples[0] === text))
const stations = computed(() => settings.value?.music.stations.map((s) => s.name).filter(Boolean) ?? [])

// --- a time of its own
const everyDay = [0, 1, 2, 3, 4, 5, 6]
const timed = (c: OwnCommand) => Boolean(c.at)
function setTimed(c: OwnCommand, on: boolean) {
  c.at = on ? '22:30' : ''
  c.days = on ? [...everyDay] : []
}
const toggleDay = (c: OwnCommand, d: number) => (c.days = c.days.includes(d) ? c.days.filter((x) => x !== d) : [...c.days, d])
const real = computed(() => (robots.value ?? []).filter((r) => !r.virtual))

async function saveOwn() {
  const ready = own.value.filter((c) => c.phrases.length || c.steps.length || c.reply)
  const wrong = ready.some((c) => !c.phrases.length || c.phrases.some((p) => p.length < 3)) ? 'Every command needs a phrase of at least three letters.'
    : ready.some((c) => c.at && !c.days.length) ? 'Pick at least one day for the command that has a time, or switch its time off.'
      : ready.flatMap((c) => c.steps.map(stepMissing)).find(Boolean)
  if (wrong) {
    useToast().show(wrong)
    return false
  }
  if (!(await save('own', { commands: ready }))) return false
  own.value = ready
  ownSaved.value = JSON.stringify(ready)
  emit('saved')
  return true
}
</script>

<template>
  <section v-show="!hidden" id="your-own" v-bind="$attrs" class="scroll-mt-28 print:hidden">
    <h2 class="mb-1 flex items-center gap-2 text-lg font-extrabold">
      <span class="flex size-8 items-center justify-center rounded-xl bg-primary/15 text-primary"><Wand2 class="size-4" /></span>
      Your own
    </h2>
    <p class="mb-3 max-w-3xl text-sm text-muted-foreground">
      Teach it a phrase: what it answers, how it looks, and what it does. One phrase can do several things, like “good night” setting the alarm and
      switching off the lights, and it can run by itself at a set time. Yours win over the built-in ones, so you can replace any of those too.
    </p>
    <div v-if="ideas.length" class="mb-4 flex flex-wrap items-center gap-2">
      <span class="text-sm text-muted-foreground">Start from an idea:</span>
      <button v-for="i in ideas" :key="i.key" type="button" class="rounded-full border bg-background/40 px-3 py-1.5 text-sm font-semibold transition-colors hover:border-primary/60 hover:text-primary md:py-1" @click="addIdea(i)">{{ i.label }}</button>
    </div>
    <div ref="list" class="grid items-start gap-3 xl:grid-cols-2">
      <Card v-for="(c, i) in own" :key="c.id" data-own class="gap-4 px-4 py-4">
        <div class="flex items-start gap-2">
          <Field label="When you say" hint="One phrase, or a few with commas between them." class="min-w-0 flex-1" :for="`own-p-${c.id}`">
            <Input :id="`own-p-${c.id}`" :model-value="phrasesOf(c)" placeholder="movie time, start the movie" @change="setPhrases(c, ($event.target as HTMLInputElement).value)" />
          </Field>
          <Button variant="ghost" size="icon" class="mt-6" :aria-label="`Remove the command ${c.phrases[0] ?? ''}`" @click="own.splice(i, 1)"><Trash2 /></Button>
        </div>
        <Field label="It answers" :for="`own-r-${c.id}`" data-answer>
          <Input :id="`own-r-${c.id}`" v-model="c.reply" maxlength="300" placeholder="Lights down. Enjoy the film!" />
        </Field>
        <div class="grid grid-cols-3 gap-2">
          <Field label="Face" :for="`own-e-${c.id}`">
            <Select :id="`own-e-${c.id}`" v-model="c.expression"><option v-for="e in expressions" :key="e.key" :value="e.key">{{ e.label }}</option></Select>
          </Field>
          <Field label="Chest" :for="`own-c-${c.id}`">
            <Select :id="`own-c-${c.id}`" v-model="c.chest"><option v-for="a in drawings" :key="a.key" :value="a.key">{{ a.label }}</option></Select>
          </Field>
          <Field label="Arms" :for="`own-g-${c.id}`">
            <Select :id="`own-g-${c.id}`" v-model="c.gesture"><option v-for="g in gestures" :key="g.key" :value="g.key">{{ g.key === 'none' ? 'Still' : g.label }}</option></Select>
          </Field>
        </div>

        <div class="space-y-2">
          <p class="text-sm font-semibold">And it does</p>
          <ol v-if="c.steps.length" class="space-y-2">
            <li v-for="(s, n) in c.steps" :key="n" class="rounded-xl border bg-background/40 px-3 py-2.5">
              <div class="flex items-center gap-1">
                <p class="min-w-0 flex-1 text-sm font-bold"><span class="mr-1.5 text-muted-foreground tabular-nums">{{ n + 1 }}</span>{{ kindOf(s).label }}</p>
                <Button variant="ghost" size="icon-sm" :disabled="n === 0" :aria-label="`Move “${kindOf(s).label}” up`" @click="move(c, n, -1)"><ChevronUp /></Button>
                <Button variant="ghost" size="icon-sm" :disabled="n === c.steps.length - 1" :aria-label="`Move “${kindOf(s).label}” down`" @click="move(c, n, 1)"><ChevronDown /></Button>
                <Button variant="ghost" size="icon-sm" :aria-label="`Remove “${kindOf(s).label}”`" @click="c.steps.splice(n, 1)"><X /></Button>
              </div>
              <div v-if="!['sleep', 'music_stop'].includes(s.do)" class="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                <template v-if="s.do === 'dim' || s.do === 'volume'">
                  <input v-model.number="s.level" type="range" :min="s.do === 'dim' ? 5 : 0" max="100" step="5" class="min-w-32 flex-1" :aria-label="s.do === 'dim' ? 'Brightness' : 'Volume'" />
                  <span class="w-10 text-right font-semibold tabular-nums">{{ s.level }}%</span>
                </template>
                <template v-else-if="s.do === 'mode'">
                  <Select v-model="s.mode" class="min-w-36 flex-1" aria-label="Sound mode"><option v-for="m in soundModes" :key="m.key" :value="m.key">{{ m.label }}</option></Select>
                  <Select v-model.number="s.minutes" class="min-w-36 flex-1" aria-label="For how long">
                    <option v-for="[v, l] in ([[0, 'until changed back'], [30, 'for half an hour'], [60, 'for an hour'], [120, 'for 2 hours'], [240, 'for 4 hours'], [480, 'for 8 hours']] as const)" :key="v" :value="v">{{ l }}</option>
                  </Select>
                </template>
                <template v-else-if="s.do === 'alarm'">
                  <Input v-model="s.at" type="time" class="w-32" aria-label="Time of the alarm" />
                  <label class="flex items-center gap-2"><Switch v-model="s.workdays" aria-label="Only when that is a weekday" /> Only when that is a weekday</label>
                </template>
                <template v-else-if="s.do === 'timer'">
                  <Input v-model.number="s.minutes" type="number" min="1" max="600" class="w-24" aria-label="Minutes" /> minutes
                </template>
                <template v-else-if="s.do === 'music'">
                  <Input v-model="s.what" maxlength="120" class="min-w-40 flex-1" placeholder="Rain sounds, a playlist, a station…" aria-label="What to play" />
                  <button v-for="name in stations.slice(0, 6)" :key="name" type="button" class="rounded-full border px-2.5 py-1 text-xs font-semibold hover:border-primary hover:text-primary" :class="s.what === name && 'border-primary text-primary'" @click="s.what = name">{{ name }}</button>
                </template>
                <template v-else-if="s.do === 'call'">
                  <Select v-model="s.method" class="w-24" aria-label="How to call it"><option value="GET">GET</option><option value="POST">POST</option></Select>
                  <Input v-model="s.url" class="min-w-40 flex-1" placeholder="http://homeassistant.local:8123/api/webhook/lights-off" aria-label="Web address" />
                  <Textarea v-if="s.method === 'POST'" v-model="s.body" rows="2" class="w-full" placeholder="What to send, as text or JSON. Leave empty to send nothing." aria-label="What to send" />
                </template>
                <template v-else-if="s.do === 'ask'">
                  <Select v-model="s.text" class="w-full" aria-label="What to ask it">
                    <option v-if="!isListed(s.text)" :value="s.text">{{ s.text }}</option>
                    <optgroup v-for="[g, l] in askable" :key="g" :label="g"><option v-for="k in l" :key="k.key" :value="k.examples[0]">{{ k.examples[0] }}</option></optgroup>
                  </Select>
                </template>
              </div>
              <p v-if="kindOf(s).hint" class="mt-1.5 text-xs text-muted-foreground">{{ kindOf(s).hint }}</p>
            </li>
          </ol>
          <Select v-if="c.steps.length < MAX_STEPS" :key="c.steps.length" model-value="" :aria-label="`Add something ${c.phrases[0] ? `“${c.phrases[0]}”` : 'this command'} does`" @update:model-value="addStep(c, String($event))">
            <option value="">{{ c.steps.length ? 'Add another step…' : 'Add something it does…' }}</option>
            <option v-for="k in stepKinds" :key="k.key" :value="k.key">{{ k.label }}</option>
          </Select>
          <template v-if="c.steps.some((s) => s.do === 'call')">
            <Field label="If a web address doesn't answer, it says" :for="`own-f-${c.id}`">
              <Input :id="`own-f-${c.id}`" v-model="c.failed" maxlength="200" placeholder="That didn't work. I couldn't reach it." />
            </Field>
            <p class="text-xs text-muted-foreground">Put <code>{result}</code> in its answer to have it read out what came back (the first line of text, or the <code>message</code>, <code>text</code>, <code>state</code> or <code>value</code> of a JSON answer).</p>
          </template>
        </div>

        <div class="space-y-3 rounded-xl border bg-background/40 px-3 py-2.5">
          <label class="flex items-center gap-2 text-sm font-semibold"><CalendarClock class="size-4 text-primary" /><span class="flex-1">Also by itself, at a set time</span><Switch :model-value="timed(c)" :aria-label="`Run ${c.phrases[0] ?? 'this command'} at a set time`" @update:model-value="setTimed(c, Boolean($event))" /></label>
          <template v-if="timed(c)">
            <div class="flex flex-wrap items-center gap-2">
              <Input :model-value="c.at" type="time" class="w-32" aria-label="At what time" @update:model-value="$event && (c.at = String($event))" />
              <div class="flex flex-wrap gap-1" role="group" aria-label="On which days">
                <button v-for="d in [1, 2, 3, 4, 5, 6, 0]" :key="d" type="button" class="rounded-lg border px-2 py-1 text-xs font-bold transition-colors" :class="c.days.includes(d) ? 'border-primary bg-primary/15 text-foreground' : 'text-muted-foreground hover:border-primary/60'" :aria-pressed="c.days.includes(d)" @click="toggleDay(c, d)">{{ dayNames[d] }}</button>
              </div>
            </div>
            <Field v-if="real.length > 1" label="On which robot" hint="Said out loud, it is always the robot you say it to.">
              <Select v-model="c.robot"><option value="">{{ real[0]?.name }} (your first robot)</option><option v-for="r in real.slice(1)" :key="r.id" :value="r.id">{{ r.name }}</option></Select>
            </Field>
            <p class="text-xs text-muted-foreground">{{ scheduleWords(c) ? `Runs ${scheduleWords(c)}.` : 'Pick at least one day.' }} It speaks the way your sound mode allows at that hour; the rest happens either way.</p>
          </template>
        </div>
      </Card>
      <button type="button" class="flex min-h-32 items-center justify-center gap-2 rounded-3xl border border-dashed text-sm font-bold text-muted-foreground transition hover:border-primary hover:text-primary" @click="add()">
        <Plus class="size-4" /> Add a command of your own
      </button>
    </div>
    <p v-if="changed" class="mt-3 text-sm text-muted-foreground">Save, then try one in the box at the top of this page. Trying it there only shows what it would do.</p>
  </section>
  <SaveBar :changed="changed" :save="saveOwn" :undo="() => (own = JSON.parse(ownSaved))" what="your commands" />
</template>
