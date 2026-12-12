<script setup lang="ts">
const props = defineProps<{ online: boolean; pending?: boolean }>()
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold"
    :class="props.pending ? 'bg-warn/20 text-foreground' : props.online ? 'bg-good/15 text-good' : 'bg-muted text-muted-foreground'"
  >
    <span class="relative flex size-2">
      <span v-if="props.online" class="absolute inline-flex size-full animate-ping rounded-full bg-good opacity-60" />
      <span class="relative inline-flex size-2 rounded-full" :class="props.pending ? 'bg-warn' : props.online ? 'bg-good' : 'bg-muted-foreground/60'" />
    </span>
    {{ props.pending ? 'Waiting to pair' : props.online ? 'Online' : 'Offline' }}
  </span>
</template>
