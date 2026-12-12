<script setup lang="ts">
import type { HTMLAttributes, StyleValue } from 'vue'
import { X } from '@lucide/vue'
import { DialogClose, DialogContent, DialogOverlay, DialogPortal } from 'reka-ui'
import { cn } from '@/lib/utils'

const props = withDefaults(
  defineProps<{
    class?: HTMLAttributes['class']
    style?: StyleValue
    /** "center" for a modal, "right" for a side sheet, "bottom" for a sheet that rises from the bottom of a phone. */
    side?: 'center' | 'right' | 'bottom'
    /** "clear" leaves the page behind the sheet undimmed, for a panel whose changes show on the board at once. */
    overlay?: 'dim' | 'clear'
  }>(),
  { class: undefined, style: undefined, side: 'center', overlay: 'dim' },
)
</script>

<template>
  <DialogPortal>
    <DialogOverlay
      :class="cn('fixed inset-0 z-50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0', props.overlay === 'clear' ? 'bg-transparent' : 'bg-black/60')"
    />
    <DialogContent
      data-slot="dialog-content"
      :style="props.style"
      :class="
        cn(
          'fixed z-50 flex flex-col gap-4 border bg-popover text-popover-foreground shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          props.side === 'center'
            // On a phone a dialog rises from the bottom, where a thumb reaches its buttons.
            ? 'top-1/2 left-1/2 max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl p-6 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-h-[92dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:p-5 max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))] max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=open]:slide-in-from-bottom-8'
            : props.side === 'bottom'
              ? 'inset-x-0 bottom-0 max-h-[85vh] w-full overflow-y-auto rounded-t-2xl border-t p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom'
              : 'inset-y-0 right-0 h-full w-full max-w-md overflow-y-auto border-l p-6 lg:max-w-xl data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right',
          props.class,
        )
      "
    >
      <slot />
      <DialogClose
        class="absolute top-4 right-4 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X class="size-4" />
        <span class="sr-only">Close</span>
      </DialogClose>
    </DialogContent>
  </DialogPortal>
</template>
