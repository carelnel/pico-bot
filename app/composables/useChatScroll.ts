import type { Ref } from 'vue'

/**
 * A chat reads down: oldest at the top, newest at the bottom, and it opens at the newest. New lines
 * come into view by themselves, unless you scrolled up to read something from before.
 * `newest` is whatever changes when a line is added, such as its id.
 */
export function useChatScroll(box: Readonly<Ref<HTMLElement | null>>, newest: () => unknown) {
  const atEnd = ref(true)
  const onScroll = () => {
    const el = box.value
    if (el) atEnd.value = el.scrollHeight - el.scrollTop - el.clientHeight < 32
  }
  function toEnd() {
    atEnd.value = true
    // Only the box itself scrolls, not the page around it.
    void nextTick(() => box.value?.scrollTo({ top: box.value.scrollHeight }))
  }
  watch(box, (el) => el && toEnd())
  watch(newest, () => atEnd.value && toEnd())
  return { atEnd, onScroll, toEnd }
}
