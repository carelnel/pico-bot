<script setup lang="ts">
import type { PageTab } from '~/composables/usePageTabs'

/** The tabs of a long page (usePageTabs): a row that stays at the top while you scroll. */
const props = defineProps<{ tabs: PageTab[] }>()
const model = defineModel<string>({ required: true })

const bar = ref<HTMLElement>()
const strip = ref<HTMLElement>()
const button = (key: string) => strip.value?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)

async function pick(key: string, focus = false) {
  const scrolled = bar.value ? window.scrollY > 0 && bar.value.getBoundingClientRect().top <= 60 : false
  model.value = key
  await nextTick()
  if (focus) button(key)?.focus()
  // Picked from far down the page: begin at the top of the new tab, not somewhere in its middle.
  if (!scrolled) return
  const first = [...document.querySelectorAll<HTMLElement>(`main [data-tab="${CSS.escape(key)}"]`)].find((el) => el.offsetParent)
  if (first) window.scrollTo({ top: first.getBoundingClientRect().top + window.scrollY - (bar.value!.getBoundingClientRect().bottom + 16) })
}
function move(step: number) {
  const at = props.tabs.findIndex((t) => t.key === model.value)
  pick(props.tabs[(at + step + props.tabs.length) % props.tabs.length]!.key, true)
}
// The open tab is in view when the row is wider than the screen.
watch(model, (key) => nextTick(() => {
  const el = button(key)
  if (el && strip.value) strip.value.scrollTo({ left: el.offsetLeft - strip.value.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
}))
</script>

<template>
  <div ref="bar" class="glass print:hidden sticky top-[57px] z-20 -mx-4 mb-6 border-b px-4 py-2 sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10">
    <div ref="strip" role="tablist" aria-label="Parts of this page" class="no-scrollbar fade-x relative -mx-4 flex gap-1.5 overflow-x-auto px-4" @keydown.right.prevent="move(1)" @keydown.left.prevent="move(-1)">
      <button
        v-for="t in tabs"
        :key="t.key"
        type="button"
        role="tab"
        :data-key="t.key"
        :aria-selected="model === t.key"
        :tabindex="model === t.key ? 0 : -1"
        class="min-h-9 shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors"
        :class="model === t.key ? 'border-primary bg-primary/12 text-primary' : 'border-transparent bg-muted/70 text-muted-foreground hover:text-foreground'"
        @click="pick(t.key)"
      >
        {{ t.label }} <span v-if="t.count !== undefined" class="text-xs opacity-70">{{ t.count }}</span>
      </button>
    </div>
  </div>
</template>
