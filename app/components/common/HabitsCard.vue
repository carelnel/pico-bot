<script setup lang="ts">
// Habits on the Today page: today's yes or no, the streak, and the last two weeks. A tap on a day
// puts that day right.
import { Check, Flame, Pause, Plus, Trash2, Trophy, X } from '@lucide/vue'
import { daysLabel, isMilestone } from '~~/shared/habits'

interface Habit { id: string; text: string; days: number[]; at: string; paused: boolean; streak: number; best: number; last: { on: string; due: boolean; done: boolean | null }[] }
const habits = ref<Habit[] | null>(null)
async function load() {
  habits.value = (await api<Habit[]>('/api/habits')) ?? habits.value
}
usePoll(load, 15_000)

const today = (h: Habit) => h.last.at(-1)!
async function answer(h: Habit, on: string, done: boolean | null) {
  const r = await api<Habit>(`/api/habits/${h.id}/day`, { method: 'POST', body: { on, done } })
  if (r && done && on === today(h).on && isMilestone(r.streak)) useToast().good(`${r.streak} in a row. Well done!`)
  load()
}
const next = (done: boolean | null) => (done === null ? true : done ? false : null)
const dayWords = (on: string) => new Date(`${on}T12:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
const answered = (done: boolean | null) => (done === null ? 'no answer' : done ? 'yes' : 'no')

const editing = ref<Partial<Habit> | null>(null)
const week = [[1, 'M', 'Monday'], [2, 'T', 'Tuesday'], [3, 'W', 'Wednesday'], [4, 'T', 'Thursday'], [5, 'F', 'Friday'], [6, 'S', 'Saturday'], [0, 'S', 'Sunday']] as const
const open = (h?: Habit) => (editing.value = h ? { ...h } : { text: '', days: [0, 1, 2, 3, 4, 5, 6], at: '18:00', paused: false })
function toggle(day: number) {
  const days = editing.value!.days!
  editing.value!.days = days.includes(day) ? days.filter((d) => d !== day) : [...days, day]
}
async function save() {
  const { id, text, days, at, paused } = editing.value!
  const ok = await api(id ? `/api/habits/${id}` : '/api/habits', { method: id ? 'PUT' : 'POST', body: { text, days, at, ...(id && { paused }) } })
  if (ok) editing.value = null
  load()
}
async function remove() {
  await api(`/api/habits/${editing.value!.id}`, { method: 'DELETE' })
  editing.value = null
  load()
}
</script>

<template>
  <Card class="gap-4 px-6">
    <div class="flex items-center gap-3">
      <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Flame class="size-5" /></span>
      <div class="min-w-0 flex-1">
        <h2 class="text-lg font-extrabold">Habits</h2>
        <p class="text-sm text-muted-foreground">It asks, you say yes or no, and it counts the days in a row.</p>
      </div>
      <Button variant="outline" size="sm" @click="open()"><Plus /> Habit</Button>
    </div>
    <ul v-if="habits?.length" class="space-y-2">
      <li v-for="h in habits" :key="h.id" class="space-y-2 rounded-xl border bg-background/40 px-3 py-2.5" :class="h.paused && 'opacity-60'">
        <div class="flex items-center gap-2">
          <button type="button" class="group min-w-0 flex-1 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" :aria-label="`Change: ${h.text}`" @click="open(h)">
            <span class="block truncate text-sm font-bold first-letter:uppercase group-hover:text-primary">{{ h.text }}</span>
            <span class="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <span v-if="h.paused" class="inline-flex items-center gap-1"><Pause class="size-3" />on hold</span>
              <span v-else>{{ daysLabel(h.days) }}, asks at {{ h.at }}</span>
              <span v-if="h.best > h.streak" class="inline-flex items-center gap-1"><Trophy class="size-3" />best {{ h.best }}</span>
            </span>
          </button>
          <span class="inline-flex items-center gap-1 text-lg font-extrabold tabular-nums" :class="h.streak ? 'text-primary' : 'text-muted-foreground'" :title="`${h.streak} in a row`"><Flame class="size-5" />{{ h.streak }}<span class="sr-only">in a row</span></span>
          <template v-if="!h.paused && today(h).due">
            <Button size="icon-sm" :variant="today(h).done === true ? 'default' : 'outline'" :aria-pressed="today(h).done === true" :aria-label="`Yes, today: ${h.text}`" @click="answer(h, today(h).on, today(h).done === true ? null : true)"><Check /></Button>
            <Button size="icon-sm" :variant="today(h).done === false ? 'secondary' : 'ghost'" :aria-pressed="today(h).done === false" :aria-label="`Not today: ${h.text}`" @click="answer(h, today(h).on, today(h).done === false ? null : false)"><X /></Button>
          </template>
        </div>
        <div class="flex gap-1" role="group" :aria-label="`The last two weeks: ${h.text}`">
          <button
            v-for="d in h.last" :key="d.on" type="button" :title="`${dayWords(d.on)}: ${answered(d.done)}`" :aria-label="`${dayWords(d.on)}: ${answered(d.done)}`"
            class="relative h-2.5 min-w-0 flex-1 rounded-full outline-none after:absolute after:-inset-y-2.5 after:inset-x-0 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            :class="d.done ? 'bg-primary' : d.done === false ? 'bg-destructive/50' : d.due ? 'bg-muted-foreground/30' : 'bg-muted'"
            @click="answer(h, d.on, next(d.done))" />
        </div>
      </li>
    </ul>
    <p v-else-if="habits" class="rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">No habits yet. Say “ask me every day at six if I did my exercises”, or add one here.</p>

    <Dialog :open="Boolean(editing)" @update:open="(v: boolean) => !v && (editing = null)">
      <DialogContent v-if="editing">
        <DialogHeader>
          <DialogTitle>{{ editing.id ? 'Change this habit' : 'A new habit' }}</DialogTitle>
          <DialogDescription>It asks at this time, and once more later if you didn't answer.</DialogDescription>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="save">
          <Field label="Did you ...?"><Input v-model="editing.text" maxlength="80" placeholder="do your exercises" /></Field>
          <Field label="On these days">
            <div class="flex gap-1.5" role="group" aria-label="Days">
              <button v-for="[d, letter, name] in week" :key="d" type="button" :aria-pressed="editing.days!.includes(d)" :aria-label="name" class="size-10 rounded-full border text-sm font-bold transition-colors" :class="editing.days!.includes(d) ? 'border-primary bg-primary/15 text-primary' : 'text-muted-foreground'" @click="toggle(d)">{{ letter }}</button>
            </div>
          </Field>
          <Field label="Asks at"><Input v-model="editing.at" type="time" required class="w-32" /></Field>
          <Field v-if="editing.id" label="On hold" hint="It doesn't ask for a while. The answers are kept." inline><Switch v-model="editing.paused" /></Field>
          <DialogFooter>
            <Button v-if="editing.id" type="button" variant="ghost" class="text-destructive sm:mr-auto" @click="remove"><Trash2 /> Delete</Button>
            <Button type="button" variant="outline" @click="editing = null">Cancel</Button>
            <Button type="submit" :disabled="(editing.text ?? '').trim().length < 3 || !editing.days!.length || !editing.at">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </Card>
</template>
