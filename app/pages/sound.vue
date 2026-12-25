<script setup lang="ts">
import { BellRing, LoaderCircle, Moon, Play, SlidersHorizontal, Sparkles } from '@lucide/vue'
import { alertKinds, deliveryFor, alarmTunes } from '~~/shared/settings'
import type { AlertKind, Delivery, Settings } from '~~/shared/settings'
import { clone } from '~/lib/utils'

const { settings, robotId, save } = useSettings({ hold: true })
const { today, refresh } = useToday()

// The parts of "sound" this page edits. Mute and the mode itself are changed live by the controls at the top.
type Edited = Omit<Settings['sound'], 'mode' | 'muted' | 'modeUntil'>
const pickEdited = (s: Settings['sound']): Edited => {
  const { mode: _mode, muted: _muted, modeUntil: _until, ...rest } = clone(s)
  return rest
}
const sound = ref<Edited | null>(null)
const pickDay = ({ timerOnChest, wakeLight, wakeLightMinutes, snoozeMinutes }: Settings['day']) => ({ timerOnChest, wakeLight, wakeLightMinutes, snoozeMinutes })
const day = ref<ReturnType<typeof pickDay> | null>(null)
watch(settings, (s) => {
  if (!s || sound.value) return
  sound.value = pickEdited(s.sound)
  day.value = pickDay(s.day)
}, { immediate: true })

const changed = computed(() => {
  const s = settings.value
  if (!s || !sound.value || !day.value) return false
  return JSON.stringify(pickEdited(s.sound)) !== JSON.stringify(sound.value) || JSON.stringify(pickDay(s.day)) !== JSON.stringify(day.value)
})
async function saveAll() {
  if (!sound.value || !day.value) return false
  const ok = (await save('sound', sound.value, true)) && (await save('day', day.value))
  refresh()
  return Boolean(ok)
}
function undo() {
  const s = settings.value
  if (!s) return
  sound.value = pickEdited(s.sound)
  day.value = pickDay(s.day)
}

const choices = [
  { value: 'auto', label: 'Follow the mode' },
  { value: 'speak', label: 'Say it' },
  { value: 'soft', label: 'Say it softly' },
  { value: 'visual', label: 'Only show it' },
  { value: 'off', label: 'Never' },
]
const outcome: Record<Delivery, { text: string; tone: 'good' | 'brand' | 'warn' | 'neutral' }> = {
  speak: { text: 'Says it', tone: 'good' },
  soft: { text: 'Says it softly', tone: 'good' },
  visual: { text: 'Shows it', tone: 'brand' },
  hold: { text: 'Holds it for later', tone: 'warn' },
  drop: { text: 'Skips it', tone: 'neutral' },
}
/** What would happen right now, with what is on the page (saved or not) and the mode in force. */
function rightNow(kind: AlertKind): Delivery {
  const s = settings.value
  if (!s || !sound.value) return 'speak'
  return deliveryFor({ ...s.sound, ...sound.value }, kind, today.value?.robots.find((r) => r.id === robotId.value)?.sound.night ?? false)
}
const trying = ref<string | null>(null)
async function tryIt(kind: AlertKind) {
  if (changed.value) await saveAll()
  trying.value = kind
  const r = await api<{ delivered: Delivery[] }>('/api/notify/test', { method: 'POST', body: { kind, ...(robotId.value ? { robotId: robotId.value } : {}) } })
  trying.value = null
  if (!r) return
  if (!r.delivered.length) useToast().show('No robot is paired yet, so there was nobody to tell.')
  else useToast().good(`Sent. Your robot: ${[...new Set(r.delivered)].map((d) => outcome[d].text.toLowerCase()).join(', ')}.`)
  refresh()
}
const priorityLabel = { urgent: 'You set it', normal: 'Worth knowing', low: 'Nice to have' }
</script>

<template>
  <div v-if="settings && sound && day">
    <PageHeader eyebrow="Everyday" title="Sound & alerts" subtitle="How loud your robot is, how bright, and how it gets your attention when it has something to tell you.">
      <SaveBar :changed="changed" :save="saveAll" :undo="undo" />
    </PageHeader>

    <Card class="mb-6 gap-5 px-6">
      <div class="flex items-center gap-3">
        <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><SlidersHorizontal class="size-5" /></span>
        <div>
          <h2 class="text-lg font-extrabold">Right now</h2>
          <p class="text-sm text-muted-foreground">These apply at once. You can also say it to the robot: “mute”, “quiet mode”, “do not disturb for an hour” or “back to normal”.</p>
        </div>
      </div>
      <QuickControls :key="robotId ?? ''" />
    </Card>

    <div class="grid gap-6 xl:grid-cols-5">
      <!-- Per kind -->
      <Card class="gap-4 px-6 xl:col-span-3">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><BellRing class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">What it tells you about</h2>
            <p class="text-sm text-muted-foreground">Each kind follows the mode above unless you pick something quieter for it. The right-hand column is what would happen this minute.</p>
          </div>
        </div>
        <ul class="divide-y">
          <li v-for="k in alertKinds" :key="k.key" class="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 py-3 md:grid-cols-[1fr_10rem_8.5rem_auto]">
            <div class="min-w-0 max-md:col-span-2">
              <p class="flex items-center gap-2 text-sm font-bold">{{ k.label }} <Badge>{{ priorityLabel[k.priority] }}</Badge></p>
              <p class="text-xs text-muted-foreground">{{ k.blurb }}</p>
            </div>
            <Select :model-value="sound.kinds[k.key] ?? 'auto'" class="max-md:col-span-2" :aria-label="`How ${k.label.toLowerCase()} arrive`" @update:model-value="sound.kinds[k.key] = $event as never">
              <option v-for="c in choices" :key="c.value" :value="c.value">{{ c.label }}</option>
            </Select>
            <Badge :tone="outcome[rightNow(k.key)].tone" class="justify-center">{{ outcome[rightNow(k.key)].text }}</Badge>
            <Button variant="outline" size="sm" class="rounded-full" :disabled="trying === k.key" :aria-label="`Try a ${k.label.toLowerCase()} alert`" @click="tryIt(k.key)">
              <LoaderCircle v-if="trying === k.key" class="animate-spin" /><Play v-else /> Try
            </Button>
          </li>
        </ul>
        <p class="text-xs text-muted-foreground">In do not disturb, timers and alarms still show (silently), reminders and meetings are held until it ends, and the nice-to-haves are skipped.</p>
      </Card>

      <div class="space-y-6 xl:col-span-2">
        <!-- Night -->
        <Card class="gap-5 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Moon class="size-5" /></span>
            <div class="min-w-0 flex-1">
              <h2 class="text-lg font-extrabold">Night mode</h2>
              <p class="text-sm text-muted-foreground">Quieter and dimmer between two times, every day.</p>
            </div>
            <Switch v-model="sound.quietEnabled" aria-label="Night mode" />
          </div>
          <template v-if="sound.quietEnabled">
            <div class="grid grid-cols-2 gap-4">
              <Field label="From" for="quiet-from"><Input id="quiet-from" v-model="sound.quietFrom" type="time" /></Field>
              <Field label="Until" for="quiet-to"><Input id="quiet-to" v-model="sound.quietTo" type="time" /></Field>
            </div>
            <Field label="At night, alerts are" for="quiet-mode">
              <Select id="quiet-mode" v-model="sound.quietMode">
                <option value="soft">said softly</option>
                <option value="visual">only shown</option>
                <option value="dnd">held until morning (do not disturb)</option>
              </Select>
            </Field>
            <Field label="Dim the screen and chest" inline><Switch v-model="sound.quietDim" aria-label="Dim at night" /></Field>
            <Field v-if="sound.quietDim" :label="`Night brightness: ${sound.quietBrightness}% of the usual`">
              <input v-model.number="sound.quietBrightness" type="range" min="5" max="100" step="5" class="w-full" aria-label="Night brightness" />
            </Field>
          </template>
        </Card>

        <!-- Details -->
        <Card class="gap-5 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Sparkles class="size-5" /></span>
            <div>
              <h2 class="text-lg font-extrabold">The details</h2>
              <p class="text-sm text-muted-foreground">How an alert looks and sounds.</p>
            </div>
          </div>
          <Field label="Sound before it speaks up" hint="So you know it is about to say something." for="alert-chime">
            <Select id="alert-chime" v-model="sound.alertChime">
              <option value="ding">Two bright notes</option>
              <option value="soft">One low note</option>
              <option value="off">Nothing</option>
            </Select>
          </Field>
          <Field label="Alarm and timer tune" hint="Plays before it says that your alarm or timer went off. Try it with “Try it” next to Alarms above." for="alarm-tune">
            <Select id="alarm-tune" v-model="sound.alarmTune">
              <option v-for="t in alarmTunes" :key="t.key" :value="t.key">{{ t.label }}</option>
            </Select>
          </Field>
          <Field :label="`Soft voice: ${sound.softVolume}% of the usual volume`">
            <input v-model.number="sound.softVolume" type="range" min="10" max="100" step="5" class="w-full" aria-label="Soft voice volume" />
          </Field>
          <Field label="Scroll the words across the chest" hint="When an alert is only shown, its words run across the 8×8 lights." inline><Switch v-model="sound.scrollText" aria-label="Scroll words on the chest" /></Field>
          <Field :label="sound.repeatUrgent ? `Timers and alarms ring again ${sound.repeatUrgent} time${sound.repeatUrgent > 1 ? 's' : ''}` : 'Timers and alarms ring once'" hint="Every half minute, until you tap its head, talk to it or press Stop in the portal.">
            <input v-model.number="sound.repeatUrgent" type="range" min="0" max="5" step="1" class="w-full" aria-label="How often timers and alarms ring again" />
          </Field>
          <Field label="Catch me up afterwards" hint="When do not disturb ends, it tells you what it held back." inline><Switch v-model="sound.catchUp" aria-label="Catch up after do not disturb" /></Field>
          <Field label="Show a running timer on the chest" hint="The minutes left, and the seconds in the last minute." inline><Switch v-model="day.timerOnChest" aria-label="Timer on the chest" /></Field>
          <Field label="Sunrise before an alarm" hint="In the minutes before an alarm its face and chest slowly brighten, with a sun on its chest, so the alarm is less of a shock." inline><Switch v-model="day.wakeLight" aria-label="Sunrise before an alarm" /></Field>
          <Field v-if="day.wakeLight" :label="`Starts ${day.wakeLightMinutes} minutes before`">
            <input v-model.number="day.wakeLightMinutes" type="range" min="2" max="30" step="1" class="w-full" aria-label="Minutes of sunrise" />
          </Field>
          <Field :label="`“Snooze” pushes a reminder back ${day.snoozeMinutes} minutes`" shared>
            <input v-model.number="day.snoozeMinutes" type="range" min="1" max="60" step="1" class="w-full" aria-label="Snooze length" />
          </Field>
        </Card>
      </div>
    </div>
  </div>
  <PageLoading v-else />
</template>
