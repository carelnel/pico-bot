<script setup lang="ts">
// The virtual robot, small, in the corner of every other page while it is switched on: change a
// setting anywhere in the portal and watch what the robot makes of it.
import { ChevronDown, History, Maximize2, MessagesSquare, Mic, Scaling, Square, X } from '@lucide/vue'

const route = useRoute()
const { view, on, status, tuckedAway, mic, parts, talkClick, conversation } = useVirtualRobot()
// What was said, in a window of its own beside the robot. It starts closed: it covers part of the page.
const chatOpen = ref(false)
const me = computed(() => status.value?.robot ?? null)
const shown = computed(() => on.value && route.path !== '/virtual' && route.path !== '/login')

// Three sizes, remembered in this browser: small to keep out of the way, large to really look at it.
const sizes = [
  { key: 'small', label: 'small', width: 172, robot: 146, text: 'text-xs', lines: 'max-h-[4.5rem]' },
  { key: 'medium', label: 'medium', width: 248, robot: 216, text: 'text-sm', lines: 'max-h-[6.5rem]' },
  { key: 'large', label: 'large', width: 340, robot: 300, text: 'text-base', lines: 'max-h-[9rem]' },
] as const
const sizeKey = ref<string>('small')
onMounted(() => (sizeKey.value = localStorage.getItem('pico-bot-virtual-dock') ?? 'small'))
const at = computed(() => Math.max(0, sizes.findIndex((s) => s.key === sizeKey.value)))
const size = computed(() => sizes[at.value]!)
const next = computed(() => sizes[(at.value + 1) % sizes.length]!)
function resize() {
  sizeKey.value = next.value.key
  localStorage.setItem('pico-bot-virtual-dock', sizeKey.value)
}
const modeWords: Record<string, string> = { idle: 'Awake', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', sleeping: 'Asleep', clock: 'Resting' }
</script>

<template>
  <Transition enter-active-class="transition duration-300" enter-from-class="translate-y-4 opacity-0" leave-active-class="transition duration-200" leave-to-class="translate-y-4 opacity-0">
    <aside v-if="shown" class="fixed right-4 bottom-24 z-40 lg:bottom-5 print:hidden" aria-label="Virtual robot">
      <button v-if="tuckedAway" type="button" class="flex items-center gap-2 rounded-full border bg-card-solid px-3.5 py-2 text-sm font-bold shadow-lg" @click="tuckedAway = false">
        <span class="size-2 rounded-full bg-good" /> Virtual robot
      </button>
      <div v-else class="flex flex-col items-end gap-3 lg:flex-row">
      <section v-if="chatOpen && me" class="w-[min(24rem,calc(100vw-2rem))] rounded-3xl border bg-card-solid p-4 shadow-xl" :aria-label="`What you and ${me.name} said`">
        <div class="mb-3 flex items-center justify-between gap-2">
          <p class="min-w-0 truncate font-extrabold">What you and {{ me.name }} said</p>
          <button type="button" class="rounded-lg p-1 text-muted-foreground hover:text-foreground" aria-label="Hide what was said" title="Hide" @click="chatOpen = false"><X class="size-4" /></button>
        </div>
        <ChatHistory :robot-id="me.id" :name="me.name" :live="view" box-class="max-h-[min(24rem,calc(100dvh-37rem))] min-h-32 lg:max-h-[min(26rem,calc(100dvh-14rem))]" />
      </section>
      <div class="max-w-[calc(100vw-2rem)] rounded-3xl border bg-card-solid p-3 shadow-xl transition-[width] duration-200" :style="{ width: `${size.width}px` }">
        <div class="mb-1 flex items-center justify-between gap-1">
          <span class="truncate text-xs font-bold text-muted-foreground">{{ view.power === 'starting' ? 'Starting' : modeWords[view.mode] }}</span>
          <span class="flex">
            <button v-if="me" type="button" class="rounded-lg p-1 hover:text-foreground" :class="chatOpen ? 'text-primary' : 'text-muted-foreground'" :aria-expanded="chatOpen" aria-label="What was said before" title="What was said before" @click="chatOpen = !chatOpen"><History class="size-3.5" /></button>
            <button type="button" class="rounded-lg p-1 text-muted-foreground hover:text-foreground" :aria-label="`Change its size (now ${size.label}, next ${next.label})`" :title="`Make it ${next.label}`" @click="resize"><Scaling class="size-3.5" /></button>
            <NuxtLink to="/virtual" class="rounded-lg p-1 text-muted-foreground hover:text-foreground" aria-label="Open the virtual robot" title="Open the virtual robot"><Maximize2 class="size-3.5" /></NuxtLink>
            <button type="button" class="rounded-lg p-1 text-muted-foreground hover:text-foreground" aria-label="Tuck it away (it keeps running)" title="Tuck it away (it keeps running)" @click="tuckedAway = true"><ChevronDown class="size-3.5" /></button>
          </span>
        </div>
        <div class="flex justify-center"><VirtualStage :size="Math.min(size.robot, size.width - 26)" /></div>
        <VirtualCaption v-if="view.saying" :text="view.saying" :at="view.sayingAt" class="mt-1 rounded-xl bg-primary/10 px-2.5 py-1.5 leading-snug" :class="[size.text, size.lines]" />
        <div v-if="parts.audio" class="mt-2 flex gap-1.5">
        <Button size="sm" :variant="view.recording || view.typeNow ? 'destructive' : 'secondary'" class="min-w-0 flex-1 rounded-xl" :disabled="view.power !== 'on'" @click="view.typeNow ? navigateTo('/virtual') : talkClick()">
          <component :is="view.recording ? Square : Mic" /> {{ view.recording ? 'Done' : view.typeNow ? 'Type to it' : mic === 'ok' ? 'Talk' : 'Talk (type)' }}
        </Button>
        <Button size="sm" :variant="view.talking ? 'destructive' : 'secondary'" class="rounded-xl px-2.5" :disabled="view.power !== 'on'" :aria-pressed="view.talking" :aria-label="view.talking ? 'End the conversation' : 'Have a conversation'" :title="view.talking ? 'End the conversation' : 'Have a conversation: it keeps listening after every answer'" @click="conversation"><component :is="view.talking ? X : MessagesSquare" /></Button>
        </div>
      </div>
      </div>
    </aside>
  </Transition>
</template>
