<script setup lang="ts">
import { Check, Pipette } from '@lucide/vue'
import { PopoverAnchor, PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { inkOn, wireColors, wireName } from '~~/shared/wires'

/**
 * The choice of colours for one wire. What's in the slot opens it; or, for a wire in the picture, it
 * opens beside `at`. (It can't sit inside the picture: what is drawn from an <svg> becomes svg too.)
 */
const props = defineProps<{ wire: string; at?: Element }>()
const open = defineModel<boolean>('open', { default: false })
const { look, colorOf, paint } = useWiringLook()
const picked = computed(() => look.value.colors[props.wire])
const own = computed(() => Boolean(picked.value) && !wireColors.some((c) => c.color === picked.value))
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverAnchor v-if="at" :reference="at" />
    <PopoverTrigger v-else as-child><slot /></PopoverTrigger>
    <PopoverPortal>
      <PopoverContent :side-offset="6" :collision-padding="12" :aria-label="`Colour of the ${wireName(wire)} wire`" class="z-50 w-64 rounded-2xl border bg-popover p-3 text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
        <p class="mb-2 text-sm font-bold">{{ wireName(wire) }} wire</p>
        <div class="grid grid-cols-6 gap-1.5">
          <PopoverClose
            v-for="c in wireColors"
            :key="c.color"
            class="flex size-8 items-center justify-center rounded-full border border-foreground/25 transition-transform hover:scale-110"
            :style="{ background: c.color, color: inkOn(c.color) }"
            :title="c.name"
            :aria-label="c.name"
            :aria-pressed="picked === c.color"
            @click="paint(wire, c.color)"
          >
            <Check v-if="picked === c.color" class="size-4" />
          </PopoverClose>
        </div>
        <div class="mt-3 flex items-center justify-between gap-2 border-t pt-2.5 text-xs font-semibold">
          <label class="relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg text-muted-foreground focus-within:ring-2 focus-within:ring-ring hover:text-foreground">
            <span class="flex size-6 items-center justify-center rounded-full border border-foreground/25" :style="own ? { background: picked, color: inkOn(picked!) } : undefined"><Check v-if="own" class="size-3.5" /><Pipette v-else class="size-3.5" /></span>
            Another colour
            <input type="color" class="absolute inset-0 cursor-pointer opacity-0" :value="colorOf(wire)" @input="paint(wire, ($event.target as HTMLInputElement).value)">
          </label>
          <PopoverClose v-if="picked" class="text-primary hover:underline" @click="paint(wire)">Usual colour</PopoverClose>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
