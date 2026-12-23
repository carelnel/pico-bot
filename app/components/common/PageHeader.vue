<script setup lang="ts">
defineOptions({ inheritAttrs: false })
const props = defineProps<{ title: string; subtitle?: string; eyebrow?: string; /** Leave out the row of "On this page" chips. */ plain?: boolean }>()
// The browser tab, the phone's task switcher and history all say which page this is.
useHead({ title: () => `${props.title} · Pico-Bot` })
</script>

<template>
  <div v-bind="$attrs" class="mb-4 flex flex-wrap items-end justify-between gap-4">
    <div class="max-w-2xl">
      <p v-if="eyebrow" class="mb-1 text-xs font-bold tracking-widest text-primary uppercase">{{ eyebrow }}</p>
      <h1 class="text-3xl font-extrabold tracking-tight text-balance sm:text-4xl">{{ title }}</h1>
      <p v-if="subtitle" class="mt-2 text-pretty text-muted-foreground">{{ subtitle }}</p>
    </div>
    <div class="flex flex-wrap gap-2"><slot /></div>
  </div>
  <PageSections v-if="!plain" />
  <div v-else class="mb-4" />
</template>
