<script setup lang="ts">
// What the virtual robot is saying, with the word it has reached marked and kept in view: a long
// reply scrolls by itself inside its box instead of being cut off.
const props = defineProps<{ text: string; at: number }>()

const words = computed(() => props.text.split(/\s+/).filter(Boolean))
// A word takes about as long as it has letters, and a comma or full stop is a breath.
const ends = computed(() => {
  let sum = 0
  const marks = words.value.map((w) => (sum += w.length + 1 + (/[.!?…:]["')\]]?$/.test(w) ? 5 : /[,;]$/.test(w) ? 2 : 0)))
  return marks.map((m) => m / (sum || 1))
})
const now = computed(() => {
  if (props.at >= 1) return -1
  const i = ends.value.findIndex((end) => props.at < end)
  return i < 0 ? words.value.length - 1 : i
})

const box = ref<HTMLElement | null>(null)
watch([now, () => props.text], async () => {
  await nextTick()
  const el = box.value
  if (!el || now.value < 0) return
  const word = el.querySelector<HTMLElement>('[data-now]')
  if (!word) return
  // Only this box is moved (never the page): the word sits around the middle line.
  const top = word.offsetTop - (el.clientHeight - word.offsetHeight) / 2
  el.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}, { flush: 'post' })
</script>

<template>
  <p ref="box" class="relative overflow-y-auto overscroll-contain" tabindex="0">
    <template v-for="(w, i) in words" :key="i">
      <span :data-now="i === now ? '' : undefined" class="rounded transition-colors duration-150" :class="now < 0 ? '' : i === now ? 'bg-primary/30 text-foreground' : i > now ? 'opacity-55' : ''">{{ w }}</span>{{ ' ' }}
    </template>
  </p>
</template>
