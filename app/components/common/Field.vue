<script setup lang="ts">
/** A setting: its name, a line on what it does, and the control. */
defineProps<{ label: string; hint?: string; inline?: boolean; for?: string }>()
</script>

<template>
  <div :class="inline ? 'flex items-center justify-between gap-6' : 'space-y-2'">
    <div :class="inline && 'min-w-0'">
      <label :for="$props.for" class="text-sm font-semibold">{{ label }}</label>
      <p v-if="hint" class="mt-0.5 text-xs text-muted-foreground">{{ hint }}</p>
    </div>
    <div :class="inline && 'shrink-0'"><slot /></div>
  </div>
</template>
