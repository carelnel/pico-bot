<script setup lang="ts">
// When in the week you talk to it: a square per hour of each weekday, darker for more. One hue,
// and the count is in the tooltip, so nothing depends on telling shades apart.
const props = defineProps<{ cells: number[][] }>()
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const most = computed(() => Math.max(1, ...props.cells.flat()))
const shade = (n: number) => (n ? `color-mix(in oklch, var(--primary) ${Math.round(22 + 78 * (n / most.value))}%, transparent)` : undefined)
const hover = ref<{ d: number; h: number } | null>(null)
const hour = (h: number) => `${String(h).padStart(2, '0')}:00`
</script>

<template>
  <div>
    <div class="grid gap-[3px]" style="grid-template-columns: 2.25rem repeat(24, minmax(0, 1fr))" @mouseleave="hover = null">
      <template v-for="(row, d) in cells" :key="d">
        <span class="self-center text-[11px] text-muted-foreground">{{ days[d] }}</span>
        <span v-for="(n, h) in row" :key="h" class="aspect-square rounded-[4px] bg-muted/70" :class="hover?.d === d && hover?.h === h ? 'ring-2 ring-foreground/60' : ''" :style="{ background: shade(n) }" :title="`${days[d]} ${hour(h)}: ${n}`" @mouseenter="hover = { d, h }" @click="hover = { d, h }" />
      </template>
      <span />
      <span v-for="h in 24" :key="h" class="text-center text-[10px] text-muted-foreground">{{ (h - 1) % 3 === 0 ? h - 1 : '' }}</span>
    </div>
    <div class="mt-2 flex items-center justify-between text-xs text-muted-foreground">
      <span>{{ hover ? `${days[hover.d]} ${hour(hover.h)} to ${hour((hover.h + 1) % 24)}: ${cells[hover.d]![hover.h]} conversation${cells[hover.d]![hover.h] === 1 ? '' : 's'}` : 'Hour of the day, in your time' }}</span>
      <span class="flex items-center gap-1">fewer <i v-for="s in [0, 0.25, 0.5, 0.75, 1]" :key="s" class="inline-block size-3 rounded-[3px] bg-muted/70" :style="{ background: s ? `color-mix(in oklch, var(--primary) ${Math.round(22 + 78 * s)}%, transparent)` : undefined }" /> more</span>
    </div>
  </div>
</template>
