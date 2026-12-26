<script setup lang="ts">
// Whole looks (shared/looks.ts): keep what the robot looks like now under a name, put one on, and
// have it change by itself at a time of day.
import { Check, Clock, LoaderCircle, Pencil, Plus, RefreshCw, Shirt, Trash2, X } from '@lucide/vue'
import type { Look, LookPlan } from '~~/shared/looks'
import { MAX_LOOKS, planDays, wears } from '~~/shared/looks'
import { clockPalette } from '~~/shared/clock'
import { faceLook } from '~~/shared/settings'
import type { Settings } from '~~/shared/settings'

const props = defineProps<{
  robotId: string | null
  /** The page has changes that are not saved. */
  changed: boolean
  saveAll: () => Promise<boolean | undefined>
}>()
/** The robot wears another look now: the page had better start from it. */
const emit = defineEmits<{ worn: [] }>()
const { settings, save } = useSettings({ hold: true })
const { looks, refresh, wear } = useLooks()

const on = (l: Look) => Boolean(settings.value && !props.changed && wears(settings.value, l))
const faceOf = (l: Look) => faceLook({ ...settings.value!.face, ...l.face } as Settings['face'])
const colorOf = (l: Look) => (l.chest.colors as Record<string, string>)[l.chest.idleAnimation] ?? null

const busy = ref('')
async function put(l: Look) {
  if (props.changed && !(await confirmIt({ title: `Put on ${l.name}?`, text: 'What you changed on this page and didn\'t save is lost.', yes: 'Put it on' }))) return
  busy.value = l.id
  const ok = await wear(l, props.robotId)
  busy.value = ''
  if (!ok) return
  emit('worn')
  useToast().good(`${l.name}, coming up. It changes within a few seconds.`)
}

const naming = ref<{ id: string | null; name: string } | null>(null)
async function keep() {
  const n = naming.value
  if (!n?.name.trim()) return
  // A look is what the robot wears, so changes on the page are saved first.
  if (!n.id && props.changed && !(await props.saveAll())) return
  busy.value = n.id ?? 'new'
  const ok = n.id
    ? await api(`/api/looks/${n.id}`, { method: 'PATCH', body: { name: n.name.trim() } })
    : await api('/api/looks', { method: 'POST', body: { name: n.name.trim(), robotId: props.robotId } })
  busy.value = ''
  if (!ok) return
  naming.value = null
  await refresh()
}
async function again(l: Look) {
  if (!(await confirmIt({ title: `Change ${l.name}?`, text: 'It becomes what your robot looks like now.', yes: 'Change it' }))) return
  if (props.changed && !(await props.saveAll())) return
  if (await api(`/api/looks/${l.id}`, { method: 'PATCH', body: { from: props.robotId } })) await refresh()
}
async function remove(l: Look) {
  const planned = plan.value.some((p) => p.look === l.id)
  if (!(await confirmIt({ title: `Delete ${l.name}?`, text: planned ? 'It goes for every robot, and so do the times it is planned for here.' : 'It goes for every robot. A robot that wears it keeps looking the same.', yes: 'Delete', danger: true }))) return
  if (!(await api(`/api/looks/${l.id}`, { method: 'DELETE' }))) return
  if (planned) await savePlan(plan.value.filter((p) => p.look !== l.id))
  await refresh()
}

// --- by itself ---
const plan = computed(() => settings.value?.looks.plan ?? [])
const savePlan = (next: LookPlan) => save('looks', { plan: [...next].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)) }, true)
const change = (i: number, part: Partial<LookPlan[number]>) => savePlan(plan.value.map((p, n) => (n === i ? { ...p, ...part } : p)))
function add() {
  // The next one along, at an hour that makes sense for a first and a second line.
  const look = looks.value?.find((l) => !plan.value.some((p) => p.look === l.id)) ?? looks.value?.[0]
  if (look) void savePlan([...plan.value, { at: ['08:00', '18:00', '22:00'][plan.value.length] ?? '12:00', days: 'every', look: look.id }])
}
</script>

<template>
  <Card v-if="settings" class="gap-5 px-6">
    <div class="flex flex-wrap items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Shirt class="size-5" /></span>
      <div class="min-w-40 flex-1">
        <h2 class="text-lg font-extrabold">Whole looks</h2>
        <p class="text-sm text-muted-foreground">Keep this face, chest and clock together under a name, and change into it in one go.</p>
      </div>
      <Button v-if="!naming && (looks?.length ?? 0) < MAX_LOOKS" size="sm" variant="secondary" @click="naming = { id: null, name: '' }"><Plus /> Keep this look</Button>
    </div>
    <form v-if="naming" class="flex flex-wrap items-center gap-2 rounded-2xl border bg-background/40 p-3" @submit.prevent="keep">
      <Input v-model="naming.name" maxlength="24" class="min-w-40 flex-1" :placeholder="looks?.length ? 'Evening' : 'Work'" aria-label="Name of the look" autofocus />
      <Button type="submit" size="sm" :disabled="!naming.name.trim() || !!busy">{{ naming.id ? 'Save the name' : changed ? 'Save and keep it' : 'Keep it' }}</Button>
      <Button type="button" size="sm" variant="ghost" @click="naming = null">Cancel</Button>
      <div v-if="!naming.id && !looks?.length" class="flex w-full flex-wrap gap-1.5">
        <Button v-for="n in ['Work', 'Evening', 'Weekend', 'Demo']" :key="n" type="button" size="sm" variant="outline" class="rounded-full" @click="naming.name = n">{{ n }}</Button>
      </div>
    </form>
    <p v-if="looks && !looks.length && !naming" class="rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">Set your robot up the way you like it for work and keep that. Then do the same for the evening.</p>
    <ul v-if="looks?.length" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      <li v-for="l in looks" :key="l.id" class="flex flex-col items-center gap-2 rounded-2xl border bg-background/40 p-3 text-center" :class="on(l) && 'border-primary ring-2 ring-primary/30'">
        <button type="button" class="flex w-full flex-col items-center gap-2" :disabled="!!busy" :aria-label="on(l) ? `${l.name}, on now` : `Put on ${l.name}`" @click="put(l)">
          <span class="relative">
            <RobotPreview :size="96" :expression="l.face.idleExpression" :look="faceOf(l)" :shell="settings.face.shell" :chest="l.chest.idleAnimation" :chest-color="colorOf(l)" :chest-weather-temp="l.chest.weatherTemp" :mono="settings.chest.driver === 'max7219'" :look-around="false" />
            <span v-if="l.clock.enabled" class="absolute right-[-14px] bottom-0 size-9 overflow-hidden rounded-full ring-2 ring-background" title="The clock it rests with"><ClockFace :face="l.clock.face" :colors="clockPalette(l.clock.face, l.clock.matchFace, faceOf(l), l.clock.own)" :options="{ hour24: settings.clock.hour24, showSeconds: l.clock.showSeconds, showDate: l.clock.showDate, own: l.clock.own }" :time-zone="settings.clock.timeZone" still /></span>
          </span>
          <span class="flex max-w-full items-center gap-1 text-sm font-extrabold"><LoaderCircle v-if="busy === l.id" class="size-3.5 animate-spin" /><Check v-else-if="on(l)" class="size-3.5 shrink-0 text-primary" /> <span class="truncate">{{ l.name }}</span></span>
        </button>
        <span class="flex">
          <Button size="icon" variant="ghost" class="size-9" :aria-label="`Rename ${l.name}`" title="Rename" @click="naming = { id: l.id, name: l.name }"><Pencil /></Button>
          <Button v-if="!on(l)" size="icon" variant="ghost" class="size-9" :aria-label="`Make ${l.name} what it looks like now`" title="Make it what your robot looks like now" @click="again(l)"><RefreshCw /></Button>
          <Button size="icon" variant="ghost" class="size-9" :aria-label="`Delete ${l.name}`" title="Delete" @click="remove(l)"><Trash2 /></Button>
        </span>
      </li>
    </ul>
    <div v-if="looks?.length" class="space-y-3 rounded-2xl border bg-background/40 p-4">
      <div class="flex flex-wrap items-center gap-2">
        <div class="min-w-40 flex-1">
          <p class="flex items-center gap-2 text-sm font-semibold"><Clock class="size-4 text-primary" /> Change by itself</p>
          <p class="text-xs text-muted-foreground">At these times. If you change it by hand, that stays until the next one.</p>
        </div>
        <Button v-if="plan.length < 12" size="sm" variant="secondary" @click="add"><Plus /> Add a time</Button>
      </div>
      <div v-for="(p, i) in plan" :key="i" class="flex flex-wrap items-center gap-2">
        <Input type="time" class="min-w-40 flex-1 sm:w-32 sm:min-w-32 sm:flex-none" :model-value="p.at" aria-label="At what time" @change="($event.target as HTMLInputElement).value && change(i, { at: ($event.target as HTMLInputElement).value })" />
        <Button size="icon" variant="ghost" class="sm:order-last" aria-label="Take this time away" title="Take this time away" @click="savePlan(plan.filter((_, n) => n !== i))"><X /></Button>
        <Select class="min-w-28 flex-1" :model-value="p.days" aria-label="On which days" @update:model-value="change(i, { days: $event as (typeof p)['days'] })"><option v-for="d in planDays" :key="d.key" :value="d.key">{{ d.label }}</option></Select>
        <Select class="min-w-28 flex-1" :model-value="p.look" aria-label="Which look" @update:model-value="change(i, { look: String($event) })">
          <option v-if="!looks.some((l) => l.id === p.look)" :value="p.look">A look that was deleted</option>
          <option v-for="l in looks" :key="l.id" :value="l.id">{{ l.name }}</option>
        </Select>
      </div>
    </div>
    <p v-if="looks?.length" class="text-xs text-muted-foreground">Or say "switch to your {{ looks[0]!.name.toLowerCase() }} look". They are on the <NuxtLink to="/remote" class="font-semibold text-primary hover:underline">Remote</NuxtLink> too, and a button can go through them (<NuxtLink to="/buttons" class="font-semibold text-primary hover:underline">Buttons</NuxtLink>).</p>
  </Card>
</template>
