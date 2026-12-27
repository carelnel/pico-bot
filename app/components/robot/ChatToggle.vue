<script setup lang="ts">
import { ChevronDown, History } from '@lucide/vue'

const open = defineModel<boolean>({ required: true })
</script>

<template>
  <Button type="button" variant="outline" size="sm" class="rounded-full" :aria-expanded="open" @click="open = !open">
    <History /> {{ open ? 'Hide what was said' : 'What was said before' }} <ChevronDown class="transition-transform" :class="open && 'rotate-180'" />
  </Button>
</template>
