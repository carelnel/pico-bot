<script setup lang="ts">
import { CircleHelp, Plus, X } from '@lucide/vue'
import { ago } from '~/lib/time'

/** What the robots were told this week and got wrong, with one tap to make a command of it. */
interface Unclear { phrase: string; reason: 'no_ai' | 'couldnt' | 'ai_lost' | 'again'; times: number; lastAt: string; reply: string; robotId: string; detail?: string }
const emit = defineEmits<{ teach: [phrase: string] }>()
const { robots } = useRobots()
const list = ref<Unclear[] | null>(null)
const load = async () => (list.value = (await $fetch<Unclear[]>('/api/commands/unclear').catch(() => null)) ?? list.value)
usePoll(load, 20_000)
defineExpose({ load })
const all = ref(false)
const shown = computed(() => (all.value ? list.value ?? [] : (list.value ?? []).slice(0, 6)))
const nameOf = (id: string) => ((robots.value?.length ?? 0) > 1 ? robots.value?.find((r) => r.id === id)?.name : '')
const why = (u: Unclear) => ({
  no_ai: u.detail || 'It isn\'t a command, and there was no AI to ask.',
  couldnt: 'It knew the command, but not what to do with the rest.',
  ai_lost: 'The AI didn\'t know what you meant.',
  again: 'You said it again right after its answer.',
})[u.reason]
async function hide(u: Unclear) {
  if (!(await api('/api/commands/unclear', { method: 'POST', body: { hide: u.phrase } }))) return
  list.value = list.value?.filter((x) => x !== u) ?? null
}
</script>

<template>
  <section v-if="list" id="not-understood" class="scroll-mt-28 print:hidden">
    <h2 class="mb-1 flex items-center gap-2 text-lg font-extrabold">
      <span class="flex size-8 items-center justify-center rounded-xl bg-primary/15 text-primary"><CircleHelp class="size-4" /></span>
      What it didn't understand
    </h2>
    <p class="mb-3 max-w-3xl text-sm text-muted-foreground">Sentences from the last seven days that got no good answer. Make a command of one, and it knows next time.</p>
    <p v-if="!list.length" class="rounded-2xl border border-dashed px-5 py-6 text-sm text-muted-foreground">Nothing this week. A sentence appears here when nothing could answer it, or when you had to say it again.</p>
    <ul v-else class="grid gap-2 xl:grid-cols-2">
      <li v-for="u in shown" :key="u.phrase" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card px-4 py-3">
        <div class="min-w-0 flex-1 basis-56">
          <p class="font-bold break-words">“{{ u.phrase }}” <Badge v-if="u.times > 1" class="ml-1 align-middle">{{ u.times }} times</Badge></p>
          <p class="text-sm text-muted-foreground">{{ why(u) }}</p>
          <p class="line-clamp-2 text-xs text-muted-foreground">{{ nameOf(u.robotId) ? `${nameOf(u.robotId)}, ` : '' }}{{ ago(u.lastAt) }}<template v-if="u.reply">, answered: “{{ u.reply }}”</template></p>
        </div>
        <div class="flex items-center gap-1">
          <Button variant="outline" size="sm" class="rounded-full" @click="emit('teach', u.phrase)"><Plus /> Make a command</Button>
          <Button variant="ghost" size="icon-sm" :aria-label="`Take “${u.phrase}” off the list`" @click="hide(u)"><X /></Button>
        </div>
      </li>
    </ul>
    <Button v-if="list.length > 6" variant="ghost" size="sm" class="mt-2 rounded-full" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${list.length}` }}</Button>
  </section>
</template>
