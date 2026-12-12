<script setup lang="ts">
defineProps<{ title: string; subtitle?: string; eyebrow?: string }>()
</script>

<template>
  <div class="mb-8 flex flex-wrap items-end justify-between gap-4">
    <div class="max-w-2xl">
      <p v-if="eyebrow" class="mb-1 text-xs font-bold tracking-widest text-primary uppercase">{{ eyebrow }}</p>
      <h1 class="text-3xl font-extrabold tracking-tight sm:text-4xl">{{ title }}</h1>
      <p v-if="subtitle" class="mt-2 text-muted-foreground">{{ subtitle }}</p>
    </div>
    <div class="flex flex-wrap gap-2"><slot /></div>
  </div>
</template>
