<script setup lang="ts">
// A sentence from our own guide text with **bold**, *italic* and `code` shown as such.
const props = defineProps<{ text: string }>()
const parts = computed(() => {
  const out: { kind: 'text' | 'b' | 'i' | 'code'; text: string }[] = []
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*/g
  let last = 0
  for (const m of props.text.matchAll(re)) {
    if (m.index > last) out.push({ kind: 'text', text: props.text.slice(last, m.index) })
    out.push(m[1] !== undefined ? { kind: 'code', text: m[1] } : m[2] !== undefined ? { kind: 'b', text: m[2] } : { kind: 'i', text: m[3]! })
    last = m.index + m[0].length
  }
  if (last < props.text.length) out.push({ kind: 'text', text: props.text.slice(last) })
  return out
})
</script>

<template>
  <span><template v-for="(p, n) in parts" :key="n"><code v-if="p.kind === 'code'" class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{{ p.text }}</code><b v-else-if="p.kind === 'b'" class="text-foreground">{{ p.text }}</b><i v-else-if="p.kind === 'i'">{{ p.text }}</i><template v-else>{{ p.text }}</template></template></span>
</template>
