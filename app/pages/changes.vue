<script setup lang="ts">
import { ArrowRight, Undo2 } from '@lucide/vue'
import type { ChangeEntry, SettingChange } from '~~/shared/changes'
import { changeWords, sectionPages, settingLabel } from '~~/shared/changes'
import type { SettingsSection } from '~~/shared/settings'

// What was changed in the settings, newest first, each with a way back.
const { load, settings } = useSettings()
const { robots } = useRobots()
const PAGE = 40
const shown = ref(PAGE)
const changes = ref<SettingChange[] | null>(null)
const more = computed(() => (changes.value?.length ?? 0) > shown.value)
async function refresh() {
  // One more than is shown tells whether there is more to show.
  const r = await api<SettingChange[]>('/api/changes', { query: { limit: shown.value + 1 } })
  if (r) changes.value = r
}
usePoll(refresh, 15_000)
watch(shown, refresh)

const timeZone = computed(() => settings.value?.clock.timeZone || undefined)
const dayOf = (at: string) => new Date(at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: timeZone.value })
const timeOf = (at: string) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: timeZone.value })
const today = computed(() => dayOf(new Date().toISOString()))
const yesterday = computed(() => dayOf(new Date(Date.now() - 86400_000).toISOString()))
const days = computed(() => {
  const out: { day: string; changes: SettingChange[] }[] = []
  for (const c of (changes.value ?? []).slice(0, shown.value)) {
    const day = dayOf(c.at)
    if (out.at(-1)?.day === day) out.at(-1)!.changes.push(c)
    else out.push({ day, changes: [c] })
  }
  return out.map((d) => ({ ...d, day: d.day === today.value ? 'Today' : d.day === yesterday.value ? 'Yesterday' : d.day }))
})

const robotName = (id: string | null) => (id ? robots.value?.find((r) => r.id === id)?.name ?? 'A robot that is gone' : 'All robots')
const several = computed(() => (robots.value?.length ?? 0) > 1)
/** "Face, Chest of Pico". */
const where = (c: SettingChange) => [...new Set(c.entries.map((e) => sectionPages[e.section as SettingsSection] ?? e.section))].join(', ')
const whose = (c: SettingChange) => (several.value ? [...new Set(c.entries.map((e) => robotName(e.robotId)))].join(' and ') : '')
const isColour = (v: string) => /^#[0-9a-f]{6}$/i.test(v)
const FEW = 5
const open = reactive(new Set<number>())
const lines = (c: SettingChange) => (open.has(c.id) ? c.entries : c.entries.slice(0, FEW))
const mixed = (c: SettingChange) => new Set(c.entries.map((e) => e.robotId)).size > 1 && several.value
const label = (c: SettingChange, e: ChangeEntry) => `${mixed(c) ? `${robotName(e.robotId)}: ` : ''}${settingLabel(e.section, e.key)}`

const busy = ref(0)
async function undo(c: SettingChange) {
  if (c.since && !(await confirmIt({ title: 'Undo this one?', text: 'Something in it was changed again later on. That newer choice is replaced too, by what it was before this change.', yes: 'Undo it' }))) return
  busy.value = c.id
  const r = await api<{ back: number; left: number }>(`/api/changes/${c.id}/undo`, { method: 'POST' })
  busy.value = 0
  if (!r) return
  useToast().good(r.left ? 'Put back, except for a key or password: those are not kept.' : 'Put back the way it was.')
  await Promise.all([refresh(), load()])
}
</script>

<template>
  <div>
    <PageHeader title="Earlier settings" subtitle="What was changed, and when. Undo one change and the rest stays as it is; an undo can be undone too." plain />
    <PageLoading v-if="!changes" />
    <EmptyState v-else-if="!changes.length" title="Nothing has changed yet">
      From now on, every setting you save is listed here with what it was before.
    </EmptyState>
    <div v-else class="max-w-3xl space-y-8">
      <section v-for="d in days" :key="d.day" class="space-y-3">
        <h2 class="text-lg font-extrabold">{{ d.day }}</h2>
        <ol class="space-y-3">
          <li v-for="c in d.changes" :key="c.id" class="rounded-2xl border bg-card px-4 py-3" :class="c.undone && 'opacity-60'">
            <div class="flex flex-wrap items-start gap-x-3 gap-y-2">
              <div class="min-w-48 flex-1">
                <p class="font-bold">{{ c.undoOf ? `Undone: ${where(c)}` : c.what ?? where(c) }}</p>
                <p class="text-xs text-muted-foreground">{{ [timeOf(c.at), whose(c), c.undone && 'undone since'].filter(Boolean).join(' · ') }}</p>
              </div>
              <Button v-if="c.canUndo" size="sm" variant="outline" class="rounded-xl" :disabled="busy === c.id" :aria-label="`Undo the change of ${timeOf(c.at)}: ${c.what ?? where(c)}`" @click="undo(c)"><Undo2 /> Undo</Button>
            </div>
            <ul class="mt-2 space-y-1.5 text-sm">
              <li v-for="e in lines(c)" :key="`${e.robotId}${e.section}${e.key}`" class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span class="font-semibold">{{ label(c, e) }}</span>
                <span v-if="e.secret" class="text-muted-foreground">was changed. The old one isn't kept, so type it again to go back.</span>
                <span v-else-if="changeWords(e)" class="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                  <template v-for="(v, i) in [changeWords(e)!.from, changeWords(e)!.to]" :key="i">
                    <ArrowRight v-if="i" class="size-3.5 shrink-0" aria-label="to" />
                    <span class="inline-flex items-center gap-1.5 break-words" :class="i ? 'text-foreground' : ''"><span v-if="isColour(v)" class="size-3.5 rounded-full border" :style="{ background: v }" aria-hidden="true" />{{ v }}</span>
                  </template>
                </span>
                <span v-else class="text-muted-foreground">was changed</span>
              </li>
            </ul>
            <button v-if="c.entries.length > FEW" type="button" class="mt-2 text-sm font-semibold text-primary" :aria-expanded="open.has(c.id)" @click="open.has(c.id) ? open.delete(c.id) : open.add(c.id)">{{ open.has(c.id) ? 'Show fewer' : `Show all ${c.entries.length}` }}</button>
          </li>
        </ol>
      </section>
      <Button v-if="more" variant="outline" class="rounded-xl" @click="shown += PAGE">Show older ones</Button>
      <p class="text-sm text-pretty text-muted-foreground">Kept for half a year, up to 300 changes. Volume, brightness, mute and the sound mode are left out, and so are reminders, lists and memories: those come back from a <NuxtLink to="/about#backup" class="font-semibold text-primary">backup</NuxtLink>.</p>
    </div>
  </div>
</template>
