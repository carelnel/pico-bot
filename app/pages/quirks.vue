<script setup lang="ts">
import { Cake, Clock, Coffee, Droplets, Heart, LoaderCircle, MoonStar, PartyPopper, Play, Radar, Sparkles } from '@lucide/vue'
import { lookQuirks, quirkList } from '~~/shared/settings'
import type { Settings } from '~~/shared/settings'
import { clone } from '~/lib/utils'

const { settings, robotId, save } = useSettings({ hold: true })
const { today, refresh } = useToday()
usePoll(refresh, 6000)

const quirks = ref<Settings['quirks'] | null>(null)
watch(settings, (s) => s && !quirks.value && (quirks.value = clone(s.quirks)), { immediate: true })
const changed = computed(() => settings.value && quirks.value && JSON.stringify(settings.value.quirks) !== JSON.stringify(quirks.value))

// What a presence sensor changes (only robots that have one).
const presence = ref<Settings['presence'] | null>(null)
watch(settings, (s) => s && !presence.value && (presence.value = clone(s.presence)), { immediate: true })
const presenceChanged = computed(() => settings.value && presence.value && JSON.stringify(settings.value.presence) !== JSON.stringify(presence.value))
const mine = computed(() => today.value?.robots.filter((r) => r.id === robotId.value) ?? [])
const sensing = computed(() => mine.value.filter((r) => r.present !== null && r.present !== undefined))

async function saveAll() {
  let ok = true
  if (changed.value && quirks.value) ok = Boolean(await save('quirks', quirks.value, Boolean(presenceChanged.value)))
  if (ok && presenceChanged.value && presence.value) ok = Boolean(await save('presence', presence.value))
  return ok
}
function undo() {
  if (!settings.value) return
  quirks.value = clone(settings.value.quirks)
  presence.value = clone(settings.value.presence)
}

// The same sum the server does (fidgetGap in server/utils/quirks.ts): how long between fidgets.
function every(liveliness: number): string {
  if (liveliness <= 0) return 'It sits perfectly still.'
  const seconds = 40 * Math.pow(100 / liveliness, 1.25)
  if (seconds < 90) return `Does a little something about every ${Math.round(seconds / 5) * 5} seconds.`
  return `Does a little something about every ${Math.round(seconds / 60)} minute${Math.round(seconds / 60) === 1 ? '' : 's'}.`
}
function chatty(n: number): string {
  if (n <= 0) return 'Never speaks unless spoken to.'
  if (n < 25) return 'Says something by itself a couple of times a day.'
  if (n < 55) return 'Pipes up every hour or two.'
  if (n < 80) return 'Has a thought to share a few times an hour.'
  return 'A proper chatterbox.'
}
// The ones that change how it looks at rest are on Face & chest, with everything else about its look.
const habitsHere = quirkList.filter((q) => !lookQuirks.includes(q.key))
const presets = [
  { label: 'Calm', emoji: '🧘', liveliness: 20, chattiness: 5 },
  { label: 'Balanced', emoji: '🙂', liveliness: 50, chattiness: 30 },
  { label: 'Lively', emoji: '🤸', liveliness: 85, chattiness: 65 },
]
function isOn(key: string) {
  return quirks.value?.on[key] !== false
}
function setOn(key: string, on: boolean) {
  if (quirks.value) quirks.value.on[key] = on
}

// Birthday as two pickers; it is kept as "MM-DD".
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const birthMonth = computed({
  get: () => quirks.value?.ownerBirthday.slice(0, 2) ?? '',
  set: (m: string) => quirks.value && (quirks.value.ownerBirthday = m ? `${m}-${quirks.value.ownerBirthday.slice(3, 5) || '01'}` : ''),
})
const birthDay = computed({
  get: () => quirks.value?.ownerBirthday.slice(3, 5) ?? '',
  set: (d: string) => quirks.value && birthMonth.value && (quirks.value.ownerBirthday = `${birthMonth.value}-${d}`),
})

const trying = ref('')
async function show(robotId: string, what: string) {
  if (changed.value && quirks.value) await save('quirks', quirks.value, true)
  trying.value = `${robotId}:${what}`
  const r = await api(`/api/robots/${robotId}/try`, { method: 'POST', body: { what } })
  trying.value = ''
  if (r) useToast().good('Sent. Watch your robot.')
}
const demos = [
  { what: 'fidget', label: 'A fidget' },
  { what: 'greet', label: 'A greeting' },
  { what: 'musing', label: 'A musing' },
  { what: 'break_nudge', label: 'Break nudge' },
  { what: 'water_nudge', label: 'Water nudge' },
  { what: 'briefing', label: 'Morning briefing' },
]
</script>

<template>
  <div v-if="quirks">
    <PageHeader eyebrow="Character" title="Quirks & habits" subtitle="The little things your robot does by itself, so it feels alive on the desk. Turn it up, turn it down, or switch any of it off.">
      <SaveBar :changed="changed || presenceChanged" :save="saveAll" :undo="undo" />
    </PageHeader>

    <!-- How it is now -->
    <div v-if="mine.length" class="mb-6">
      <Card v-for="r in mine" :key="r.id" class="gap-3 px-5 py-5">
        <div class="flex items-center gap-3">
          <span class="flex size-12 items-center justify-center rounded-2xl bg-primary/15 text-2xl" aria-hidden="true">{{ r.mood.emoji }}</span>
          <div class="min-w-0 flex-1">
            <p class="truncate font-extrabold">{{ r.name }} is {{ r.mood.label }}</p>
            <p class="text-xs text-muted-foreground">{{ r.mood.why }}</p>
          </div>
          <Badge :tone="r.online ? 'good' : 'neutral'">{{ r.online ? 'on' : 'off' }}</Badge>
        </div>
        <p class="text-xs text-muted-foreground">
          <Heart class="mr-1 inline size-3.5 text-primary" />{{ r.days < 1 ? 'Joined you today' : `${r.days} day${r.days === 1 ? '' : 's'} on your desk` }}<template v-if="r.special"> · today: {{ r.special }}</template>
        </p>
        <div class="flex flex-wrap gap-1.5">
          <Button v-for="d in demos" :key="d.what" variant="outline" size="sm" class="h-7 rounded-full px-2.5 text-xs" :disabled="!r.online || trying === `${r.id}:${d.what}`" @click="show(r.id, d.what)">
            <LoaderCircle v-if="trying === `${r.id}:${d.what}`" class="size-3 animate-spin" /><Play v-else class="size-3" /> {{ d.label }}
          </Button>
        </div>
      </Card>
    </div>

    <Card class="mb-6 gap-5 px-6">
      <div class="flex items-center gap-3">
        <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Sparkles class="size-5" /></span>
        <div class="min-w-0 flex-1">
          <h2 class="text-lg font-extrabold">A life of its own</h2>
          <p class="text-sm text-muted-foreground">Off, it only moves when you talk to it or send it something.</p>
        </div>
        <Switch v-model="quirks.enabled" aria-label="Quirks on" />
      </div>
      <template v-if="quirks.enabled">
        <div class="flex flex-wrap gap-2">
          <button
            v-for="p in presets"
            :key="p.label"
            type="button"
            class="rounded-xl border px-4 py-2 text-sm font-bold transition-colors"
            :class="quirks.liveliness === p.liveliness && quirks.chattiness === p.chattiness ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'"
            @click="((quirks!.liveliness = p.liveliness), (quirks!.chattiness = p.chattiness))"
          >
            <span aria-hidden="true">{{ p.emoji }}</span> {{ p.label }}
          </button>
        </div>
        <div class="grid gap-6 md:grid-cols-2">
          <Field :label="`Liveliness: ${quirks.liveliness}`" :hint="every(quirks.liveliness)">
            <input v-model.number="quirks.liveliness" type="range" min="0" max="100" step="5" class="w-full" aria-label="Liveliness" />
            <div class="flex justify-between text-[11px] text-muted-foreground"><span>A statue</span><span>Can't sit still</span></div>
          </Field>
          <Field :label="`Chattiness: ${quirks.chattiness}`" :hint="chatty(quirks.chattiness)">
            <input v-model.number="quirks.chattiness" type="range" min="0" max="100" step="5" class="w-full" aria-label="Chattiness" />
            <div class="flex justify-between text-[11px] text-muted-foreground"><span>Silent type</span><span>Chatterbox</span></div>
          </Field>
        </div>
        <p class="text-xs text-muted-foreground">Fidgets never make a sound. What it says by itself follows Sound &amp; alerts: muted or in do not disturb it stays quiet, and it never fidgets while asleep.</p>
      </template>
    </Card>

    <div v-if="quirks.enabled" class="grid gap-6 xl:grid-cols-5">
      <Card class="gap-4 px-6 xl:col-span-3">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><PartyPopper class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Its quirks</h2>
            <p class="text-sm text-muted-foreground">Each one can be switched off by itself. Whether the day may change its look is on <NuxtLink to="/studio" class="font-semibold text-primary">Face &amp; chest</NuxtLink>.</p>
          </div>
        </div>
        <ul class="grid gap-2 sm:grid-cols-2">
          <li v-for="q in habitsHere" :key="q.key" class="flex items-start gap-3 rounded-xl border bg-background/40 px-3 py-3">
            <span class="text-xl leading-none" aria-hidden="true">{{ q.emoji }}</span>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-bold">{{ q.label }}</p>
              <p class="text-xs text-muted-foreground">{{ q.blurb }}</p>
            </div>
            <Switch :model-value="isOn(q.key)" :aria-label="q.label" @update:model-value="setOn(q.key, $event)" />
          </li>
        </ul>
      </Card>

      <Card class="gap-5 px-6 xl:col-span-2">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Clock class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Habits</h2>
            <p class="text-sm text-muted-foreground">Things it does at set times.</p>
          </div>
        </div>
        <Field label="On the hour" for="hourly">
          <Select id="hourly" v-model="quirks.hourly">
            <option value="off">Nothing</option>
            <option value="visual">A quick look at the clock</option>
            <option value="spoken">Says the time</option>
          </Select>
        </Field>

        <div class="space-y-3 rounded-2xl bg-muted/50 p-4">
          <Field label="Suggest a break" inline>
            <template #default><Switch v-model="quirks.breaks" aria-label="Break nudges" /></template>
          </Field>
          <Field v-if="quirks.breaks" :label="`Every ${quirks.breakEveryMinutes} minutes`">
            <input v-model.number="quirks.breakEveryMinutes" type="range" min="15" max="180" step="5" class="w-full" aria-label="Minutes between break nudges" />
          </Field>
          <Field label="Remind me to drink water" inline><Switch v-model="quirks.water" aria-label="Water nudges" /></Field>
          <Field v-if="quirks.water" :label="`Every ${quirks.waterEveryMinutes} minutes`">
            <input v-model.number="quirks.waterEveryMinutes" type="range" min="15" max="240" step="5" class="w-full" aria-label="Minutes between water nudges" />
          </Field>
          <template v-if="quirks.breaks || quirks.water">
            <div class="grid grid-cols-2 gap-3">
              <Field label="Between" for="work-from"><Input id="work-from" v-model="quirks.workFrom" type="time" /></Field>
              <Field label="and" for="work-to"><Input id="work-to" v-model="quirks.workTo" type="time" /></Field>
            </div>
            <Field label="Weekdays only" inline><Switch v-model="quirks.workWeekdaysOnly" aria-label="Weekdays only" /></Field>
            <p class="flex items-center gap-2 text-xs text-muted-foreground"><Coffee class="size-3.5" /><Droplets class="size-3.5" /> Only while it has seen you around lately, so it doesn't talk to an empty room.</p>
          </template>
        </div>

        <Field label="Bedtime" hint="Says good night, tells you what tomorrow starts with, and goes to sleep." inline><Switch v-model="quirks.bedtime" aria-label="Bedtime" /></Field>
        <Field v-if="quirks.bedtime" label="At" for="bedtime-at"><Input id="bedtime-at" v-model="quirks.bedtimeAt" type="time" class="w-32" /></Field>
        <p v-if="quirks.bedtime" class="-mt-2 flex items-center gap-2 text-xs text-muted-foreground"><MoonStar class="size-3.5" /> “Good night” does the same whenever you say it.</p>

        <Field label="Your birthday" shared hint="It makes a fuss on the day. Leave empty to keep it to yourself.">
          <div class="flex items-center gap-2">
            <Cake class="size-4 shrink-0 text-primary" />
            <Select v-model="birthMonth" class="flex-1" aria-label="Birthday month">
              <option value="">Not telling</option>
              <option v-for="(m, i) in months" :key="m" :value="String(i + 1).padStart(2, '0')">{{ m }}</option>
            </Select>
            <Select v-if="birthMonth" v-model="birthDay" class="w-24" aria-label="Birthday day">
              <option v-for="d in 31" :key="d" :value="String(d).padStart(2, '0')">{{ d }}</option>
            </Select>
          </div>
        </Field>
      </Card>

      <Card class="gap-5 px-6 xl:col-span-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="flex items-center gap-2 text-lg font-extrabold"><Radar class="size-5 text-primary" /> When somebody is there</h2>
            <p class="text-sm text-muted-foreground">With a presence sensor it knows whether anyone is nearby, even when you sit still.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Badge v-for="r in sensing" :key="r.id" :tone="r.present ? 'good' : 'neutral'">{{ r.present ? 'Someone is there' : 'Nobody there' }}</Badge>
            <Badge v-if="!sensing.length" tone="neutral">No sensor fitted</Badge>
          </div>
        </div>
        <template v-if="presence">
          <Field label="Use the presence sensor" inline><Switch v-model="presence.enabled" aria-label="Use the presence sensor" /></Field>
          <div v-if="presence.enabled" class="grid gap-x-8 gap-y-5 lg:grid-cols-2">
            <Field :label="presence.awayMinutes ? `Dozes off after ${presence.awayMinutes} minute${presence.awayMinutes === 1 ? '' : 's'} alone` : 'Stays awake when alone'" hint="Sleepy eyes, a dimmed screen and Zzz on its chest. While somebody is there it stays awake.">
              <input v-model.number="presence.awayMinutes" type="range" min="0" max="60" step="1" class="w-full" aria-label="Minutes alone before it dozes off" />
            </Field>
            <Field label="Wakes up when someone walks in" hint="Eyes open, a moment of surprise." inline><Switch v-model="presence.wake" aria-label="Wakes up when someone walks in" /></Field>
            <Field label="Says hello when you come back" hint="“Oh! Hello. I see you.” The first time each day you get the full good morning." inline><Switch v-model="presence.greet" aria-label="Says hello when you come back" /></Field>
            <Field v-if="presence.greet" :label="`Only after ${presence.greetAfterMinutes} minutes away`" hint="Shorter trips get a smile and no words.">
              <input v-model.number="presence.greetAfterMinutes" type="range" min="5" max="240" step="5" class="w-full" aria-label="Minutes away before it says hello" />
            </Field>
            <Field label="Tells you what you missed" hint="Reminders and timers that went off while the room was empty, said again when you are back." inline><Switch v-model="presence.missed" aria-label="Tells you what you missed" /></Field>
            <Field label="Saves its fidgets and small talk for company" hint="Nothing by itself while nobody is there. Reminders and alarms still sound." inline><Switch v-model="presence.quietWhenAway" aria-label="Quiet when nobody is there" /></Field>
          </div>
        </template>
      </Card>
    </div>
  </div>
  <PageLoading v-else />
</template>
