<script setup lang="ts">
import { ArrowDown, LoaderCircle, MessageCircle, Search } from '@lucide/vue'
import type { ConversationRecord } from '~~/shared/protocol'
import { when } from '~/lib/time'

/**
 * Everything you and a robot said to each other, as a chat: oldest at the top, opens at the newest,
 * and scrolling up fetches what came before. `live` is what is being said this moment, for a robot
 * that runs in this window: it shows here before the server has the whole answer.
 */
const props = withDefaults(defineProps<{
  robotId: string
  name?: string
  live?: { heard: string; saying: string; sayingAt: number } | null
  /** How tall the list may get. */
  boxClass?: string
}>(), { name: 'the robot', live: null, boxClass: 'max-h-[28rem]' })

const PAGE = 50
const chats = ref<ConversationRecord[]>([]) // the newest first, as the server sends them
const loaded = ref(false)
const more = ref(false)
const older = ref(false)
const find = ref('')
const query = computed(() => (find.value.trim().length >= 2 ? find.value.trim() : ''))
// An answer that arrives after you moved on to another robot or another search is not for this list.
const about = computed(() => `${props.robotId} ${query.value}`)

const fetchPage = (before?: number) =>
  $fetch<ConversationRecord[]>(`/api/robots/${props.robotId}/conversations`, { query: { limit: PAGE, ...(before ? { before } : {}), ...(query.value ? { find: query.value } : {}) } }).catch(() => null)

async function load() {
  const asked = about.value
  const newest = await fetchPage()
  if (!newest || asked !== about.value) return
  const oldest = newest.at(-1)?.id
  // What was fetched further back stays, unless the newest page is all there is.
  const kept = newest.length === PAGE && oldest !== undefined ? chats.value.filter((c) => c.id < oldest) : []
  if (!kept.length) more.value = newest.length === PAGE
  chats.value = [...newest, ...kept]
  loaded.value = true
}
usePoll(load, 2500)

const box = useTemplateRef<HTMLElement>('box')
async function loadOlder() {
  const last = chats.value.at(-1)?.id
  if (!more.value || older.value || !last) return
  older.value = true
  const asked = about.value
  const page = await fetchPage(last)
  older.value = false
  if (!page || asked !== about.value) return
  more.value = page.length === PAGE
  // What you were reading stays where it is; the earlier lines go in above it.
  const el = box.value
  const fromEnd = el ? el.scrollHeight - el.scrollTop : 0
  const seen = new Set(chats.value.map((c) => c.id))
  chats.value = [...chats.value, ...page.filter((c) => !seen.has(c.id))]
  await nextTick()
  if (el) el.scrollTop = el.scrollHeight - fromEnd
}

// The question that was just asked, until its line comes from the server.
const before = ref<number>()
watch(() => props.live?.heard, (heard) => (before.value = heard ? chats.value[0]?.id ?? 0 : undefined))
const pending = computed(() => {
  const l = props.live
  if (!l || query.value) return null
  if (l.heard) return (chats.value[0]?.id ?? 0) === before.value ? l : null
  // Something it says by itself, such as a reminder, is not a conversation and is not kept: it shows while it is said.
  return l.saying && l.saying !== chats.value[0]?.reply ? l : null
})
const speaking = (c: ConversationRecord) => Boolean(props.live && props.live.sayingAt < 1 && c.id === chats.value[0]?.id && props.live.saying.trim() === c.reply.trim())
watch(() => [props.live?.heard, props.live?.saying], () => props.live && load())

const { atEnd, onScroll, toEnd } = useChatScroll(box, () => [chats.value[0]?.id, pending.value?.heard, pending.value?.saying])
function scrolled() {
  onScroll()
  if (box.value && box.value.scrollTop < 80) void loadOlder()
}
watch(about, async () => {
  chats.value = []
  loaded.value = more.value = false
  before.value = undefined
  await load()
  toEnd()
})

const fixing = ref<number | null>(null)
async function clear() {
  if (!(await confirmIt({ title: `Clear every conversation with ${props.name}?`, text: 'The AI also forgets what you were just talking about.', yes: 'Clear them', danger: true }))) return
  if (await api<{ removed: number }>(`/api/history?what=conversations&robotId=${props.robotId}`, { method: 'DELETE' })) {
    chats.value = []
    more.value = false
    useToast().good('Conversations cleared.')
  }
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3">
    <div class="flex items-center gap-2">
      <div class="relative min-w-0 flex-1">
        <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input v-model="find" type="search" class="pl-9" placeholder="Search what was said" aria-label="Search what was said" />
      </div>
      <Button v-if="chats.length && !find" variant="outline" size="sm" @click="clear">Clear</Button>
    </div>
    <p v-if="chats.length" class="text-xs text-muted-foreground">Did it mishear you? Tap your sentence and put it right.</p>
    <div class="relative min-h-0">
      <div ref="box" tabindex="0" role="region" aria-label="Conversations, newest at the bottom" class="space-y-4 overflow-y-auto overscroll-contain [overflow-anchor:none]" :class="boxClass" @scroll.passive="scrolled">
        <p v-if="loaded && !chats.length && query" class="py-6 text-center text-sm text-muted-foreground">Nothing matches “{{ query }}”.</p>
        <p v-else-if="loaded && !chats.length && !pending" class="py-6 text-center text-sm text-muted-foreground">No conversations yet. What you and {{ name }} say to each other shows up here.</p>
        <div v-if="more" class="text-center">
          <Button variant="ghost" size="sm" class="rounded-full" :disabled="older" @click="loadOlder"><LoaderCircle v-if="older" class="animate-spin" /> {{ older ? 'Fetching earlier ones' : 'Show earlier ones' }}</Button>
        </div>
        <div v-for="c in [...chats].reverse()" :key="c.id" class="space-y-2">
          <div class="flex justify-end">
            <button type="button" class="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2 text-left text-sm break-words text-primary-foreground" title="Not what you said? Put it right" :aria-expanded="fixing === c.id" @click="fixing = fixing === c.id ? null : c.id">{{ c.heard }}</button>
          </div>
          <MisheardFix v-if="fixing === c.id" :heard="c.heard" @done="fixing = null" />
          <div class="flex items-end gap-2">
            <MessageCircle class="size-4 shrink-0 text-muted-foreground" />
            <VirtualCaption v-if="speaking(c)" :text="c.reply" :at="live!.sayingAt" class="max-w-[80%] rounded-2xl rounded-bl-md bg-muted px-4 py-2 text-sm" />
            <p v-else class="max-w-[80%] rounded-2xl rounded-bl-md bg-muted px-4 py-2 text-sm break-words">{{ c.reply }}</p>
          </div>
          <p class="text-center text-[11px] text-muted-foreground">{{ when(c.createdAt) }}<template v-if="!c.why"> · answered in {{ (c.ms / 1000).toFixed(1) }} s</template></p>
          <WhyAnswer v-if="c.why" :why="c.why" :heard="c.heard" />
        </div>
        <div v-if="pending" class="space-y-2">
          <p v-if="pending.heard" class="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2 text-sm break-words text-primary-foreground">{{ pending.heard }}</p>
          <div class="flex items-end gap-2">
            <MessageCircle class="size-4 shrink-0 text-muted-foreground" />
            <VirtualCaption v-if="pending.saying" :text="pending.saying" :at="pending.sayingAt" class="max-w-[80%] rounded-2xl rounded-bl-md bg-muted px-4 py-2 text-sm" />
            <p v-else class="rounded-2xl rounded-bl-md bg-muted px-4 py-2 text-sm text-muted-foreground">Thinking…</p>
          </div>
        </div>
      </div>
      <Button v-if="chats.length && !atEnd" variant="secondary" size="sm" class="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full shadow-lg" @click="toEnd"><ArrowDown /> Newest</Button>
    </div>
  </div>
</template>
