<script setup lang="ts">
import { House } from '@lucide/vue'

/** On a robot's page: this part is not only for this robot. Shown once there is another robot to share it with. */
const { robots } = useRobots()
</script>

<template>
  <span v-if="(robots?.length ?? 0) > 1" class="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-muted-foreground" title="Changing this changes it for every robot"><House class="size-3" /> Shared by all robots</span>
</template>
