<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{ class?: HTMLAttributes['class']; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'brand' }>(), { class: undefined, tone: 'neutral' })
const tones = {
  neutral: 'bg-muted text-muted-foreground',
  good: 'bg-good/15 text-good',
  warn: 'bg-warn/20 text-foreground',
  bad: 'bg-destructive/15 text-destructive',
  brand: 'bg-primary/15 text-primary',
}
</script>

<template>
  <span :class="cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', tones[props.tone], props.class)">
    <slot />
  </span>
</template>
