<script setup lang="ts">
/** What a page shows for the moment before its settings arrive: its outline, softly shining. */
const { reachable } = useToday()
</script>

<template>
  <div aria-busy="true">
    <p class="sr-only" role="status">{{ reachable ? 'Loading…' : 'Waiting for the server…' }}</p>
    <div class="skeleton mb-2 h-4 w-28" />
    <div class="skeleton mb-3 h-10 w-72 max-w-full" />
    <div class="skeleton mb-8 h-5 w-[32rem] max-w-full" />
    <div class="grid gap-6 lg:grid-cols-2">
      <div class="skeleton h-64 lg:col-span-2" />
      <div class="skeleton h-72" />
      <div class="skeleton h-72" />
    </div>
  </div>
</template>
