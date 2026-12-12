<script setup lang="ts" generic="T extends string | number">
import { cn } from '@/lib/utils'

/** A row of choices where one is picked, like the tabs on a phone's settings page. */
const props = defineProps<{ options: { value: T; label: string; icon?: unknown }[]; size?: 'sm' | 'md'; class?: string }>()
const model = defineModel<T>()
</script>

<template>
  <div role="radiogroup" :class="cn('inline-flex flex-wrap gap-1 rounded-xl bg-muted p-1', props.class)">
    <button
      v-for="o in props.options"
      :key="String(o.value)"
      type="button"
      role="radio"
      :aria-checked="model === o.value"
      :class="
        cn(
          'inline-flex items-center gap-1.5 rounded-lg font-medium transition-all',
          props.size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
          model === o.value ? 'bg-card-solid text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
        )
      "
      @click="model = o.value"
    >
      <component :is="o.icon" v-if="o.icon" class="size-4" />
      {{ o.label }}
    </button>
  </div>
</template>
