<script setup lang="ts">
import type { RobotSummary } from '~~/shared/protocol'
import { shellColor } from '~~/shared/shell'

/** A robot's own face, small and still: the quickest way to see which one this is. */
const props = withDefaults(defineProps<{ robot: RobotSummary | null; size?: number }>(), { size: 32 })
const { view } = useRobotView()
const look = computed(() => (props.robot ? view(props.robot).look : null))
const shell = computed(() => shellColor(props.robot ? view(props.robot).shell : null))
</script>

<template>
  <span class="flex shrink-0 items-center justify-center overflow-hidden rounded-[32%] border shadow-sm" :class="robot && !robot.online && 'opacity-60 saturate-50'" :style="{ width: `${size}px`, height: `${size}px`, background: `linear-gradient(${shell.hi}, ${shell.lo})`, borderColor: shell.edge }" aria-hidden="true">
    <span class="block overflow-hidden rounded-full" :style="{ width: `${size * 0.8}px`, height: `${size * 0.8}px` }"><RobotFace :look="look" still :look-around="false" /></span>
  </span>
</template>
