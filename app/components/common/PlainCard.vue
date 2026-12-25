<script setup lang="ts">
// Somebody else's write-up (a voice's model card, a repository's README), shown as text and only
// text: headings and list items get a little shape, links to https pages open in a new tab, and
// nothing in it is ever treated as a page.
const props = defineProps<{ text: string }>()
type Piece = { link: boolean; text: string }
const lines = computed(() =>
  props.text.split('\n').map((raw) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(raw)
    const item = /^\s*[*-]\s+(.*)$/.exec(raw)
    const body = (heading?.[1] ?? item?.[1] ?? raw).replace(/\*\*|__|`/g, '').replace(/(^|[\s("“])\*([^*\n]+)\*/g, '$1$2')
    const pieces: Piece[] = []
    let last = 0
    for (const m of body.matchAll(/https:\/\/[^\s<>"')\]]+/g)) {
      if (m.index > last) pieces.push({ link: false, text: body.slice(last, m.index) })
      pieces.push({ link: true, text: m[0].replace(/[.,;:]+$/, '') })
      last = m.index + m[0].replace(/[.,;:]+$/, '').length
    }
    if (last < body.length) pieces.push({ link: false, text: body.slice(last) })
    return { kind: heading ? 'heading' : item ? 'item' : body.trim() ? 'text' : 'gap', pieces }
  }),
)
</script>

<template>
  <div class="text-sm leading-relaxed break-words">
    <template v-for="(line, i) in lines" :key="i">
      <div v-if="line.kind === 'gap'" class="h-2" />
      <p v-else :class="line.kind === 'heading' ? 'mt-2 font-bold' : line.kind === 'item' ? 'relative pl-4 before:absolute before:left-0.5 before:content-[\'•\']' : ''">
        <template v-for="(piece, j) in line.pieces" :key="j">
          <a v-if="piece.link" :href="piece.text" target="_blank" rel="noopener noreferrer nofollow" class="text-primary underline underline-offset-2">{{ piece.text }}</a>
          <template v-else>{{ piece.text }}</template>
        </template>
      </p>
    </template>
  </div>
</template>
