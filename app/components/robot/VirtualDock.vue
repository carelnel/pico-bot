<script setup lang="ts">
// The virtual robot, small, in the corner of every other page while it is switched on: change a
// setting anywhere in the portal and watch what the robot makes of it.
import { ChevronDown, Maximize2, Mic, Square } from '@lucide/vue'

const route = useRoute()
const { view, on, tuckedAway, mic, parts, talkClick } = useVirtualRobot()
const shown = computed(() => on.value && route.path !== '/virtual' && route.path !== '/login')
const modeWords: Record<string, string> = { idle: 'Awake', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', sleeping: 'Asleep', clock: 'Resting' }
</script>

<template>
  <Transition enter-active-class="transition duration-300" enter-from-class="translate-y-4 opacity-0" leave-active-class="transition duration-200" leave-to-class="translate-y-4 opacity-0">
    <aside v-if="shown" class="fixed right-4 bottom-24 z-40 lg:bottom-5 print:hidden" aria-label="Virtual robot">
      <button v-if="tuckedAway" type="button" class="flex items-center gap-2 rounded-full border bg-card-solid px-3.5 py-2 text-sm font-bold shadow-lg" @click="tuckedAway = false">
        <span class="size-2 rounded-full bg-good" /> Virtual robot
      </button>
      <div v-else class="w-[172px] rounded-3xl border bg-card-solid p-3 shadow-xl">
        <div class="mb-1 flex items-center justify-between gap-1">
          <span class="truncate text-xs font-bold text-muted-foreground">{{ view.power === 'starting' ? 'Starting' : modeWords[view.mode] }}</span>
          <span class="flex">
            <NuxtLink to="/virtual" class="rounded-lg p-1 text-muted-foreground hover:text-foreground" aria-label="Open the virtual robot" title="Open the virtual robot"><Maximize2 class="size-3.5" /></NuxtLink>
            <button type="button" class="rounded-lg p-1 text-muted-foreground hover:text-foreground" aria-label="Tuck it away (it keeps running)" title="Tuck it away (it keeps running)" @click="tuckedAway = true"><ChevronDown class="size-3.5" /></button>
          </span>
        </div>
        <VirtualStage :size="146" />
        <p v-if="view.saying" class="mt-1 line-clamp-3 rounded-xl bg-primary/10 px-2 py-1 text-xs italic">“{{ view.saying }}”</p>
        <Button v-if="parts.audio" size="sm" :variant="view.recording || view.typeNow ? 'destructive' : 'secondary'" class="mt-2 w-full rounded-xl" :disabled="view.power !== 'on'" @click="view.typeNow ? navigateTo('/virtual') : talkClick()">
          <component :is="view.recording ? Square : Mic" /> {{ view.recording ? 'Done' : view.typeNow ? 'Type to it' : mic === 'ok' ? 'Talk' : 'Talk (type)' }}
        </Button>
      </div>
    </aside>
  </Transition>
</template>
