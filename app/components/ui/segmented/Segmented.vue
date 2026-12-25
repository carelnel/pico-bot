<script setup lang="ts" generic="T extends string | number">
import { cn } from '@/lib/utils'

/**
 * A row of choices where one is picked, like the tabs on a phone's settings page. On a phone each
 * choice is tall enough for a thumb, and a row that has to wrap fills its lines evenly.
 */
const props = defineProps<{ options: { value: T; label: string; icon?: unknown }[]; size?: 'sm' | 'md'; class?: string }>()
const model = defineModel<T>()
const root = ref<HTMLElement | null>(null)

// A radio group is one stop for Tab; the arrow keys move the choice, as they do for real radio buttons.
function move(step: number | 'first' | 'last') {
  const at = props.options.findIndex(o => o.value === model.value)
  const n = props.options.length
  const next = step === 'first' ? 0 : step === 'last' ? n - 1 : (Math.max(at, 0) + step + n) % n
  model.value = props.options[next]!.value
  nextTick(() => (root.value?.children[next] as HTMLElement | undefined)?.focus())
}
function tabStop(value: T, index: number) {
  const picked = props.options.some(o => o.value === model.value)
  return model.value === value || (!picked && index === 0) ? 0 : -1
}
</script>

<template>
  <div
    ref="root"
    role="radiogroup"
    :class="cn('inline-flex max-w-full flex-wrap gap-1 rounded-xl bg-muted p-1', props.class)"
    @keydown.right.prevent="move(1)"
    @keydown.down.prevent="move(1)"
    @keydown.left.prevent="move(-1)"
    @keydown.up.prevent="move(-1)"
    @keydown.home.prevent="move('first')"
    @keydown.end.prevent="move('last')">
    <button
      v-for="(o, i) in props.options"
      :key="String(o.value)"
      type="button"
      role="radio"
      :aria-checked="model === o.value"
      :tabindex="tabStop(o.value, i)"
      :class="
        cn(
          'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-all max-lg:min-h-9 max-lg:grow',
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
