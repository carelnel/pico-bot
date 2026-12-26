<script setup lang="ts">
/** The short messages that come and go at the bottom of the screen. Once per layout. */
const { toasts } = useToast()
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 bottom-36 z-[70] flex flex-col items-center gap-2 px-4 lg:bottom-6 lg:items-end lg:pr-6" role="status" aria-live="polite">
    <TransitionGroup name="toast">
      <div
        v-for="t in toasts"
        :key="t.id"
        class="pointer-events-auto max-w-md rounded-2xl border px-4 py-3 text-sm font-medium shadow-xl backdrop-blur-xl"
        :class="t.tone === 'bad' ? 'border-destructive/40 bg-popover text-destructive' : t.tone === 'good' ? 'border-good/40 bg-popover text-foreground' : 'bg-popover'"
      >
        <span v-if="t.tone === 'good'" class="mr-1.5 inline-block size-2 rounded-full bg-good align-middle" />{{ t.text }}
      </div>
    </TransitionGroup>
  </div>
</template>

<style>
.toast-enter-active,
.toast-leave-active {
  transition: all 0.25s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
