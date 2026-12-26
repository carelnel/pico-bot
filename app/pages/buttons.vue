<script setup lang="ts">
import { Cable, Hand, Info, LoaderCircle, Mic, Play, RotateCcw } from '@lucide/vue'
import { buttonAction, buttonActionGroups, buttonActions, buttonKeys, buttonLabels, defaultButtons, pressKeys, pressLabels, slotUsed, tapWaits } from '~~/shared/buttons'
import type { ButtonKey, ButtonSettings, ButtonSlot, PressKey } from '~~/shared/buttons'
import { clone } from '~/lib/utils'

const { settings, robotId, save } = useSettings({ hold: true })
const buttons = ref<ButtonSettings | null>(null)
watch(settings, (s) => s && !buttons.value && (buttons.value = clone(s.buttons)), { immediate: true })
const changed = computed(() => settings.value && buttons.value && JSON.stringify(settings.value.buttons) !== JSON.stringify(buttons.value))
const saveAll = async () => Boolean(buttons.value && (await save('buttons', buttons.value)))
const undo = () => settings.value && (buttons.value = clone(settings.value.buttons))

const own = computed(() => settings.value?.own.commands ?? [])
const groups = buttonActionGroups.map((label) => ({ label, actions: buttonActions.filter((a) => a.group === label) }))
/** What a press does, in a line under it, with what it needs to work. */
function about(s: ButtonSlot): string {
  if (s.do === 'none') return ''
  if (s.do === 'say') return 'As if you said this sentence to it: a question, a command, anything.'
  if (s.do.startsWith('own:')) return own.value.some((c) => `own:${c.id}` === s.do) ? 'Your own command, from Things to say.' : 'This command is gone from Things to say. Pick something else.'
  const a = buttonAction(s.do)
  return a ? `${a.does}${a.needs ? ` Needs: ${a.needs.charAt(0).toLowerCase()}${a.needs.slice(1)}.` : ''}` : ''
}
const isDefault = (b: ButtonKey) => JSON.stringify(buttons.value?.[b]) === JSON.stringify(defaultButtons[b])
const reset = (b: ButtonKey) => buttons.value && (buttons.value[b] = clone(defaultButtons[b]))
const talksOn = (b: ButtonKey) => buttons.value?.[b].tap.do === 'talk' && buttons.value[b].double.do === 'converse' && !tapWaits(buttons.value[b])
const talks = (b: ButtonKey) => pressKeys.some((p) => buttons.value?.[b][p].do === 'talk' || buttons.value?.[b][p].do === 'converse')

// "Try it" works on this robot whenever it is on, buttons or not.
const { robots } = useRobots()
const robot = computed(() => robots.value?.find((r) => r.id === robotId.value) ?? null)
const fitted = computed(() => Boolean(robot.value?.capabilities.buttons))
const trying = ref('')
async function tryIt(b: ButtonKey, p: PressKey) {
  trying.value = `${b} ${p}`
  await api(`/api/robots/${robotId.value}/button`, { method: 'POST', body: buttons.value![b][p] })
  trying.value = ''
}
</script>

<template>
  <div v-if="buttons" class="mx-auto max-w-6xl">
    <PageHeader title="Buttons" subtitle="Three touch buttons on the robot's base. Each one tells a tap, a double tap, a triple tap and a long press apart, and you decide what they do." />

    <h2 id="what-they-do" class="mb-3 text-lg font-extrabold">What they do</h2>
    <div class="grid gap-6 xl:grid-cols-3">
      <Card v-for="b in buttonKeys" :key="b" class="gap-4 px-5" :data-button="b">
        <div class="flex items-center gap-3">
          <!-- The front of the base, with this button lit. -->
          <span class="flex h-10 w-16 shrink-0 items-center justify-center gap-1.5 rounded-xl border-2 border-primary/30 bg-primary/10" aria-hidden="true">
            <span v-for="k in buttonKeys" :key="k" class="rounded-full" :class="k === b ? 'size-3.5 bg-primary ring-4 ring-primary/25' : 'size-2.5 bg-muted-foreground/35'" />
          </span>
          <div class="min-w-0 flex-1">
            <h3 class="text-lg font-extrabold">{{ buttonLabels[b] }}</h3>
            <p class="flex items-center gap-1 text-xs text-muted-foreground"><Mic v-if="talks(b)" class="size-3.5 text-primary" /> {{ talks(b) ? 'The one you talk to it with' : 'As you look at the robot' }}</p>
          </div>
          <Button v-if="!isDefault(b)" variant="ghost" size="sm" :aria-label="`${buttonLabels[b]} button back to how it came`" title="Back to how it came" @click="reset(b)"><RotateCcw /> Reset</Button>
        </div>

        <div v-for="p in pressKeys" :key="p" class="space-y-1.5 border-t pt-3">
          <label :for="`${b}-${p}`" class="text-sm font-semibold">{{ pressLabels[p] }}</label>
          <div class="flex items-center gap-2">
            <Select :id="`${b}-${p}`" v-model="buttons[b][p].do" class="min-w-0 flex-1" :aria-describedby="`${b}-${p}-about`">
              <option value="none">Nothing</option>
              <option value="say">A sentence of my own…</option>
              <optgroup v-if="own.length || buttons[b][p].do.startsWith('own:')" label="My own commands">
                <option v-for="c in own" :key="c.id" :value="`own:${c.id}`">{{ c.phrases[0] }}</option>
                <option v-if="buttons[b][p].do.startsWith('own:') && !own.some((c) => `own:${c.id}` === buttons![b][p].do)" :value="buttons[b][p].do">A command that is gone</option>
              </optgroup>
              <optgroup v-for="g in groups" :key="g.label" :label="g.label">
                <option v-for="a in g.actions" :key="a.key" :value="a.key">{{ a.label }}</option>
              </optgroup>
            </Select>
            <Button variant="outline" size="sm" class="size-9 shrink-0 p-0" :disabled="!robot?.online || !slotUsed(buttons[b][p]) || Boolean(trying)" :aria-label="`Try: ${buttonLabels[b]}, ${pressLabels[p].toLowerCase()}`" :title="robot?.online ? 'Try it now' : robot ? `${robot.name} is off` : 'No robot yet'" @click="tryIt(b, p)">
              <LoaderCircle v-if="trying === `${b} ${p}`" class="animate-spin" /><Play v-else />
            </Button>
          </div>
          <Input v-if="buttons[b][p].do === 'say'" v-model="buttons[b][p].text" maxlength="200" placeholder="What's the weather in Paris?" :aria-label="`What ${pressLabels[p].toLowerCase()} on the ${buttonLabels[b].toLowerCase()} button says`" />
          <p :id="`${b}-${p}-about`" class="text-xs text-pretty text-muted-foreground">{{ about(buttons[b][p]) }}</p>
        </div>

        <p v-if="talksOn(b)" class="mt-auto flex gap-2 rounded-xl bg-muted/60 px-3 py-2 text-xs text-pretty text-muted-foreground">
          <Info class="size-4 shrink-0 text-primary" /> A single tap doesn't wait: it listens at once, and a second tap right after it makes it a conversation.
        </p>
        <p v-else-if="slotUsed(buttons[b].tap) && tapWaits(buttons[b])" class="mt-auto flex gap-2 rounded-xl bg-muted/60 px-3 py-2 text-xs text-pretty" :class="buttons[b].tap.do === 'talk' ? 'text-foreground' : 'text-muted-foreground'">
          <Info class="size-4 shrink-0 text-primary" /> A single tap waits {{ (buttons.gapMs / 1000).toFixed(2) }} s to see if another follows.{{ buttons[b].tap.do === 'talk' ? ' Give double tap a conversation or Nothing, and triple tap Nothing, and it listens at once.' : '' }}
        </p>
      </Card>
    </div>

    <div class="mt-6 grid gap-6 lg:grid-cols-2">
      <Card class="gap-5 px-6">
        <div>
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Hand class="size-5 text-primary" /> Your fingers</h2>
          <p class="text-sm text-muted-foreground">If two taps count as one, or a tap counts as holding, change these.</p>
        </div>
        <Field :label="`Taps count together within ${(buttons.gapMs / 1000).toFixed(2)} seconds`" hint="Shorter answers a single tap sooner; longer gives you more time for the second and third.">
          <input v-model.number="buttons.gapMs" type="range" min="200" max="800" step="50" class="w-full" aria-label="Time between taps">
        </Field>
        <Field :label="`Holding starts after ${(buttons.holdMs / 1000).toFixed(1)} seconds`">
          <input v-model.number="buttons.holdMs" type="range" min="400" max="2000" step="100" class="w-full" aria-label="Time before a press counts as holding">
        </Field>
        <ul class="list-disc space-y-1 pl-4 text-sm text-muted-foreground">
          <li>While it speaks, any button hushes it. The button that talks then listens straight away.</li>
          <li>While an alarm or timer rings, any button stops it, and does nothing else.</li>
          <li>Tap to talk again while it listens, and it takes that as "that's all".</li>
        </ul>
      </Card>

      <Card class="gap-4 px-6">
        <div>
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Cable class="size-5 text-primary" /> Fitting them</h2>
          <p class="text-sm text-muted-foreground">{{ fitted ? `${robot?.name} has them.` : `${robot?.name ?? 'Your robot'} doesn't have them yet. Set them up here all the same: they are used once the buttons are in.` }}</p>
        </div>
        <ul class="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
          <li>New robot: switch on "Touch buttons" on <NuxtLink to="/firmware" class="font-semibold text-primary">Build &amp; flash</NuxtLink>; the wiring is there too.</li>
          <li>Robot already running: update it, then set the three pins on its <NuxtLink v-if="robot" :to="`/robots/${robot.id}?tab=wifi`" class="font-semibold text-primary">Overview</NuxtLink><template v-else>Overview</template> page, under Wi-Fi &amp; update.</li>
          <li>Nothing to solder yet? The <NuxtLink to="/virtual" class="font-semibold text-primary">virtual robot</NuxtLink> has the same three buttons.</li>
        </ul>
      </Card>
    </div>
    <SaveBar :changed="changed" :save="saveAll" :undo="undo" />
  </div>
  <PageLoading v-else />
</template>
