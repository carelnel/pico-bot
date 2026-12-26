<script setup lang="ts">
import { folderFor, itemFor, navGroups } from '~/lib/nav'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ title: string; subtitle?: string; eyebrow?: string; /** Leave out the row of "On this page" chips. */ plain?: boolean }>()
// The small line above the title is the folder or group the page is under in the menu, so the two always agree. A
// page about one robot says which one instead, and lets you switch.
const route = useRoute()
const page = computed(() => itemFor(route.path))
const folder = computed(() => folderFor(route.path))
const home = computed(() => navGroups.find((g) => g.entries.some((e) => e === page.value || e === folder.value)))
const group = computed(() => folder.value?.label ?? home.value?.label ?? props.eyebrow)
// The browser tab, the phone's task switcher and history all say which page this is.
useHead({ title: () => `${props.title} · Pico-Bot` })
</script>

<template>
  <div v-bind="$attrs" class="mb-4 flex flex-wrap items-end justify-between gap-4">
    <div class="max-w-2xl">
      <div v-if="page?.perRobot" class="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <RobotSwitcher :lead="page.copies ? 'Settings of' : home?.key === 'everyday' ? 'With' : 'About'" />
        <CopySettings v-if="page.copies" :page="page" />
      </div>
      <p v-else-if="group" class="mb-1 text-xs font-bold tracking-widest text-primary uppercase">{{ group }}</p>
      <h1 class="text-3xl font-extrabold tracking-tight text-balance sm:text-4xl">{{ title }}</h1>
      <p v-if="subtitle" class="mt-2 text-pretty text-muted-foreground">{{ subtitle }}</p>
    </div>
    <div class="flex flex-wrap gap-2"><slot /></div>
  </div>
  <PageSections v-if="!plain" />
  <div v-else class="mb-4" />
</template>
