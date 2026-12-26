<script setup lang="ts">
import { MessagesSquare, X } from '@lucide/vue'

/** The conversations as a card beside the robot. */
defineProps<{ robotId: string; name: string; live?: { heard: string; saying: string; sayingAt: number } | null }>()
defineEmits<{ close: [] }>()
</script>

<template>
  <Card class="gap-4 px-5 sm:px-6">
    <div class="flex items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><MessagesSquare class="size-5" /></span>
      <h2 class="min-w-0 flex-1 truncate text-lg font-extrabold" data-no-section>What you and {{ name }} said</h2>
      <Button variant="ghost" size="sm" class="size-9 rounded-full p-0" aria-label="Hide what was said" title="Hide" @click="$emit('close')"><X /></Button>
    </div>
    <ChatHistory :robot-id="robotId" :name="name" :live="live" box-class="max-h-[max(20rem,calc(100dvh-20rem))]" />
  </Card>
</template>
