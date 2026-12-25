<script setup lang="ts">
/**
 * "On this page": the cards of a long page as a row of chips that stays at the top while you
 * scroll, with the one you are reading lit up. It builds itself from the page's headings and only
 * appears when there are enough of them to get lost in.
 */
const props = withDefaults(defineProps<{ min?: number }>(), { min: 4 })
const { sections, active, go } = useSections()
const show = computed(() => sections.value.length >= props.min)

// Glass and a border only once it has stuck to the top; before that it is part of the page.
const sentinel = ref<HTMLElement>()
const stuck = ref(false)
let io: IntersectionObserver | undefined
onMounted(() => {
  io = new IntersectionObserver(([e]) => (stuck.value = !e!.isIntersecting && e!.boundingClientRect.top < 80), { rootMargin: '-64px 0px 0px 0px' })
  if (sentinel.value) io.observe(sentinel.value)
})
onBeforeUnmount(() => io?.disconnect())

// Keep the lit chip in view when the row is wider than the screen.
const strip = ref<HTMLElement>()
watch(active, (id) => {
  const chip = strip.value?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
  if (chip && strip.value) strip.value.scrollTo({ left: chip.offsetLeft - strip.value.clientWidth / 2 + chip.clientWidth / 2, behavior: 'smooth' })
})
</script>

<template>
  <div ref="sentinel" class="h-px" aria-hidden="true" />
  <nav
    v-if="show"
    aria-label="On this page"
    class="print:hidden sticky top-[57px] z-20 -mx-4 mb-6 border-b px-4 py-2 transition-colors sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10"
    :class="stuck ? 'glass border-border shadow-sm' : 'border-transparent'"
  >
    <div ref="strip" class="no-scrollbar fade-x relative -mx-4 flex gap-1.5 overflow-x-auto px-4">
      <a
        v-for="s in sections"
        :key="s.id"
        :href="`#${s.id}`"
        :data-id="s.id"
        class="shrink-0 rounded-full border px-3 py-1.5 text-sm lg:py-1 font-semibold whitespace-nowrap transition-colors"
        :class="active === s.id ? 'border-primary bg-primary/12 text-primary' : 'border-transparent bg-muted/70 text-muted-foreground hover:text-foreground'"
        :aria-current="active === s.id ? 'location' : undefined"
        @click.prevent="go(s.id)"
      >
        {{ s.label }}
      </a>
    </div>
  </nav>
  <div v-else class="mb-4" />
</template>
