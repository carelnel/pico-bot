export interface PageTab {
  key: string
  label: string
  /** How many things are in it, where that says something. */
  count?: number
}

// The tab last open on each page, for this visit: switching to another robot, or coming back, stays on it.
const lastTab = reactive(new Map<string, string>())
/** The tabs of the page that is open. Links to a card use it to bring the card's tab to the front (useSections). */
let current: { path: string; keys: () => string[]; pick: (key: string) => void } | null = null

/**
 * Splits a long page into tabs. Give each card its tab twice: `data-tab="chest"`, by which links
 * find it, and `v-show="tab === 'chest'"`. A card without either shows on every tab. Everything
 * stays on the page (only out of sight), so unsaved changes on another tab are kept and saved.
 */
export function usePageTabs(tabs: MaybeRefOrGetter<PageTab[]>) {
  const path = useRoute().path
  const keys = () => toValue(tabs).map((t) => t.key)
  const tab = computed<string>({
    get: () => {
      const was = lastTab.get(path)
      return was && keys().includes(was) ? was : keys()[0] ?? ''
    },
    set: (key) => lastTab.set(path, key),
  })
  const mine = { path, keys, pick: (key: string) => (tab.value = key) }
  current = mine
  onBeforeUnmount(() => {
    if (current === mine) current = null
  })
  return tab
}

/** Brings the tab with this element to the front. False when it isn't in one. */
export function openTabOf(el: Element): boolean {
  const key = el.closest<HTMLElement>('[data-tab]')?.dataset.tab
  if (!key || !current?.keys().includes(key)) return false
  current.pick(key)
  return true
}
