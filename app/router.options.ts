import type { RouterConfig } from '@nuxt/schema'

// Going back returns to where you were; a new page starts at the top. A link to a card on a page
// (/studio#chest) is scrolled by useSections, which waits for the card to be drawn first.
export default <RouterConfig>{
  scrollBehavior(to, from, saved) {
    if (saved) return saved
    if (to.hash) return false
    if (to.path === from.path) return false
    return { top: 0 }
  },
}
