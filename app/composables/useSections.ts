import { sectionId } from '~/lib/search'

export interface PageSection {
  id: string
  label: string
}

const sections = ref<PageSection[]>([])
const active = ref('')

/** The words of a heading itself, without the counts, icons and links that sit inside it. */
function headingLabel(h: Element): string {
  const own = [...h.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim()
  return own || (h.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** The card headings that show. With `tabs`, also those on a tab of the page that isn't open now. */
function headings(tabs = false): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('main h2')].filter((h) => (h.offsetParent !== null || (tabs && h.closest('[data-tab]'))) && !h.closest('[data-no-section]'))
}

/** Gives every card heading on the page an id and lists them, for "On this page" and for links. */
function scan() {
  const found: PageSection[] = []
  const seen = new Set<string>()
  for (const h of headings()) {
    const label = headingLabel(h)
    if (!label) continue
    // A wrapper that already has an id (written in the page) keeps it.
    const holder = h.closest<HTMLElement>('section[id], [data-slot="card"][id]')
    let id = holder?.id || h.id
    if (!id || h.dataset.autoId) {
      id = sectionId(label)
      if (!id || seen.has(id)) continue
      if (h.id !== id) h.id = id
      h.dataset.autoId = '1'
    }
    if (seen.has(id)) continue
    seen.add(id)
    found.push({ id, label })
  }
  if (found.length !== sections.value.length || found.some((f, i) => f.id !== sections.value[i]?.id || f.label !== sections.value[i]?.label)) sections.value = found
}

/**
 * The element a hash points at: an id on the page, or the heading that starts with those words.
 * `loose` also takes a heading that is only the beginning of them ("Backup" for "backups-somewhere-else"),
 * for when the card that was meant had its chance to appear.
 */
function target(hash: string, loose = false): HTMLElement | null {
  const want = decodeURIComponent(hash.replace(/^#/, ''))
  if (!want) return null
  const byId = document.getElementById(want)
  if (byId) return byId
  const named = headings(true).map((h) => ({ h, id: sectionId(headingLabel(h)) }))
  return (named.find((n) => n.id === want) ?? named.find((n) => n.id.startsWith(want)) ?? (loose ? named.find((n) => n.id && want.startsWith(n.id)) : undefined))?.h ?? null
}

function jump(el: HTMLElement, smooth: boolean) {
  el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
  const card = el.closest<HTMLElement>('[data-slot="card"], section') ?? el
  card.classList.remove('section-flash')
  // Restart the glow even when it is still fading from the last jump.
  void card.offsetWidth
  card.classList.add('section-flash')
  setTimeout(() => card.classList.remove('section-flash'), 2000)
}

/** Scrolls to the card a hash names, waiting (a few seconds at most) for the page to draw it. */
function goToHash(hash: string, smooth = false) {
  let tries = 0
  const attempt = () => {
    const el = target(hash, tries > 12)
    if (el) {
      if (el.offsetParent === null && openTabOf(el)) return void nextTick(() => jump(el, smooth))
      return jump(el, smooth)
    }
    if (++tries < 40) setTimeout(attempt, 100)
  }
  attempt()
}

/** Run once, by the layout: keeps the list of cards on the page current and follows links to them. */
export function startSections() {
  const route = useRoute()
  let observer: MutationObserver | undefined
  let queued = false
  const later = () => {
    if (queued) return
    queued = true
    setTimeout(() => {
      queued = false
      scan()
      onScroll()
    }, 120)
  }
  function onScroll() {
    let current = ''
    for (const s of sections.value) {
      const el = document.getElementById(s.id)
      if (el && el.getBoundingClientRect().top < 150) current = s.id
    }
    // At the very bottom the last card is the one being read, even when it is short.
    if (sections.value.length && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = sections.value[sections.value.length - 1]!.id
    active.value = current
  }
  onMounted(() => {
    const main = document.querySelector('main')
    if (main) {
      observer = new MutationObserver(later)
      observer.observe(main, { childList: true, subtree: true })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    later()
    if (route.hash) goToHash(route.hash)
  })
  onBeforeUnmount(() => {
    observer?.disconnect()
    window.removeEventListener('scroll', onScroll)
  })
  watch(() => route.path, () => {
    sections.value = []
    active.value = ''
    later()
  })
  watch(() => route.fullPath, () => {
    if (route.hash) goToHash(route.hash, false)
  })
}

export function useSections() {
  return { sections, active, go: (id: string) => goToHash(id, true) }
}
