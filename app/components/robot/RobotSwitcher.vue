<script setup lang="ts">
import { Bot, Check, ChevronsUpDown, Plus } from '@lucide/vue'
import { PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'

/**
 * Which robot this is about, and the way to another one. Above a robot's settings in the menu
 * (`wide`), and at the top of every page that is about one robot.
 */
withDefaults(defineProps<{ /** Fills the width of the menu. */ wide?: boolean; /** What the page does with it: "Settings of". */ lead?: string }>(), { lead: 'Settings of' })
const { robots, robot, robotId, name, pick } = useCurrentRobot()
const route = useRoute()
const guest = useIsGuest()

async function choose(id: string) {
  // On a robot's own page the other one's page takes its place.
  if (route.path.startsWith('/robots/') && route.path !== '/robots/add') {
    await navigateTo(`/robots/${id}`)
    return
  }
  await pick(id)
}
</script>

<template>
  <NuxtLink v-if="robots && !robots.length && !guest" to="/robots/add" class="inline-flex items-center gap-2.5 rounded-2xl border border-dashed bg-background/50 py-1.5 pr-3 pl-1.5 text-left transition-colors hover:border-primary/60" :class="wide && 'w-full'">
    <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary"><Bot class="size-5" /></span>
    <span class="min-w-0">
      <span class="block text-[11px] leading-tight font-semibold text-muted-foreground">{{ lead }}</span>
      <span class="block truncate text-sm leading-tight font-extrabold">your first robot</span>
    </span>
  </NuxtLink>
  <PopoverRoot v-else>
    <PopoverTrigger
      class="inline-flex max-w-full items-center gap-2.5 rounded-2xl border bg-background/50 py-1.5 pr-2.5 pl-1.5 text-left transition-colors hover:border-primary/60 data-[state=open]:border-primary"
      :class="wide && 'w-full'"
      :aria-label="`${lead} ${name}. Switch to another robot`"
    >
      <RobotAvatar :robot="robot" :size="36" />
      <span class="min-w-0" :class="wide && 'flex-1'">
        <span class="block text-[11px] leading-tight font-semibold text-muted-foreground">{{ lead }}</span>
        <span class="block truncate text-sm leading-tight font-extrabold">{{ name }}</span>
      </span>
      <ChevronsUpDown class="size-4 shrink-0 text-muted-foreground" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent align="start" :side-offset="6" :collision-padding="12" class="z-50 w-72 rounded-2xl border bg-popover p-2 text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
        <p class="px-2 pt-1 pb-1.5 text-[11px] font-bold tracking-widest text-muted-foreground uppercase">{{ guest ? 'Robots' : 'Your robots' }}</p>
        <PopoverClose
          v-for="r in robots"
          :key="r.id"
          class="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-accent"
          :class="r.id === robotId && 'bg-primary/10'"
          :aria-current="r.id === robotId ? 'true' : undefined"
          @click="choose(r.id)"
        >
          <RobotAvatar :robot="r" :size="36" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-bold">{{ r.name }}</span>
            <span class="block text-xs text-muted-foreground">{{ r.virtual ? 'In your browser' : r.online ? 'Online' : 'Offline' }}</span>
          </span>
          <Check v-if="r.id === robotId" class="size-4 shrink-0 text-primary" />
        </PopoverClose>
        <PopoverClose v-if="!guest" as-child>
          <NuxtLink to="/robots/add" class="mt-1 flex items-center gap-3 rounded-xl border-t px-2 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
            <span class="flex size-9 items-center justify-center rounded-xl bg-muted"><Plus class="size-4" /></span> Add a robot
          </NuxtLink>
        </PopoverClose>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
