<script setup lang="ts">
/** The mark behind a line of the menu: how many new problems there are, or a dot for a newer server. */
defineProps<{ kind: 'count' | 'dot' | ''; count: number }>()
</script>

<template>
  <span v-if="kind === 'count'" class="shrink-0 rounded-full bg-destructive px-1.5 text-[11px] font-bold text-destructive-foreground" :title="`${count} new problem${count === 1 ? '' : 's'}`">{{ count }}<span class="sr-only"> new problems</span></span>
  <span v-else-if="kind === 'dot'" class="size-2 shrink-0 rounded-full bg-primary" title="A newer version of the server is out"><span class="sr-only">A newer version is out</span></span>
</template>
