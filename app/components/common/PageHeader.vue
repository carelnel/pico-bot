<script setup lang="ts">
import { isActivePath, navGroups } from '~/lib/nav'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ title: string; subtitle?: string; eyebrow?: string; /** Leave out the row of "On this page" chips. */ plain?: boolean }>()
// The small line above the title is the menu group the page lives in, so the two always agree.
const route = useRoute()
const group = computed(() => navGroups.find((g) => g.items.some((i) => isActivePath(route.path, i.to)))?.label ?? props.eyebrow)
// The browser tab, the phone's task switcher and history all say which page this is.
useHead({ title: () => `${props.title} · Pico-Bot` })
</script>

<template>
  <div v-bind="$attrs" class="mb-4 flex flex-wrap items-end justify-between gap-4">
    <div class="max-w-2xl">
      <p v-if="group" class="mb-1 text-xs font-bold tracking-widest text-primary uppercase">{{ group }}</p>
      <h1 class="text-3xl font-extrabold tracking-tight text-balance sm:text-4xl">{{ title }}</h1>
      <p v-if="subtitle" class="mt-2 text-pretty text-muted-foreground">{{ subtitle }}</p>
    </div>
    <div class="flex flex-wrap gap-2"><slot /></div>
  </div>
  <PageSections v-if="!plain" />
  <div v-else class="mb-4" />
</template>
