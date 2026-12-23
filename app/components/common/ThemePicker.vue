<script setup lang="ts">
import { Check, Monitor, Moon, Sun } from '@lucide/vue'
import { accents, useTheme } from '~/composables/useTheme'

/** Light, dark or follow the device, and the colour theme. */
const { mode, accent } = useTheme()
const modes = [
  { value: 'light' as const, icon: Sun, label: 'Light' },
  { value: 'dark' as const, icon: Moon, label: 'Dark' },
  { value: 'system' as const, icon: Monitor, label: 'Auto' },
]
</script>

<template>
  <div class="space-y-3">
    <div class="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Light or dark">
      <button
        v-for="m in modes"
        :key="m.value"
        type="button"
        role="radio"
        class="flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold transition-colors"
        :class="mode === m.value ? 'bg-card-solid text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
        :aria-checked="mode === m.value"
        @click="mode = m.value"
      >
        <component :is="m.icon" class="size-4" /> {{ m.label }}
      </button>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2" role="radiogroup" aria-label="Colour theme">
      <button
        v-for="a in accents"
        :key="a.key"
        type="button"
        role="radio"
        class="flex size-8 items-center justify-center rounded-full text-white transition-transform hover:scale-110"
        :class="accent === a.key && 'ring-2 ring-foreground/70 ring-offset-2 ring-offset-popover'"
        :style="{ background: a.swatch }"
        :title="a.label"
        :aria-label="`${a.label} colour theme`"
        :aria-checked="accent === a.key"
        @click="accent = a.key"
      >
        <Check v-if="accent === a.key" class="size-4 drop-shadow" />
      </button>
    </div>
    <p class="text-center text-xs text-muted-foreground">{{ accents.find((a) => a.key === accent)?.label ?? 'Aqua' }} · remembered on this device</p>
  </div>
</template>
