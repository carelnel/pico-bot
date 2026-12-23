<script setup lang="ts">
/** A colour: a few good picks for robot eyes, or any colour from the browser's picker. */
const props = withDefaults(defineProps<{ swatches?: string[] }>(), { swatches: () => ['#93e3fb', '#7cf2c1', '#ffd166', '#ff8fab', '#c3a6ff', '#ffffff', '#ff6b4a'] })
const model = defineModel<string>({ default: '#93e3fb' })
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <button
      v-for="s in props.swatches"
      :key="s"
      type="button"
      class="size-7 rounded-full border-2 shadow-sm ring-1 ring-foreground/15 transition-transform hover:scale-110"
      :class="model.toLowerCase() === s ? 'border-foreground scale-110' : 'border-transparent'"
      :style="{ background: s }"
      :aria-label="`Colour ${s}`"
      @click="model = s"
    />
    <label class="relative flex size-7 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-muted-foreground/50 text-xs text-muted-foreground" title="Any colour">
      +
      <input v-model="model" type="color" class="absolute inset-0 cursor-pointer opacity-0" />
    </label>
    <span class="font-mono text-xs text-muted-foreground">{{ model }}</span>
  </div>
</template>
