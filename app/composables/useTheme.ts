export type ThemeMode = 'light' | 'dark' | 'system'
export const accents = [
  { key: 'aqua', label: 'Aqua', swatch: '#3cc3ef' },
  { key: 'violet', label: 'Violet', swatch: '#8f63f5' },
  { key: 'sunset', label: 'Sunset', swatch: '#f59342' },
  { key: 'mint', label: 'Mint', swatch: '#2fcf9b' },
  { key: 'rose', label: 'Rose', swatch: '#ec4f78' },
  { key: 'gold', label: 'Gold', swatch: '#e2b93b' },
  { key: 'graphite', label: 'Graphite', swatch: '#8a8f9c' },
] as const

const mode = ref<ThemeMode>('system')
const accent = ref<string>('aqua')
/** Whether the page is dark right now, whichever way that was decided. */
const dark = ref(false)
let started = false

function apply() {
  dark.value = mode.value === 'dark' || (mode.value === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const root = document.documentElement
  root.classList.toggle('dark', dark.value)
  root.dataset.accent = accents.some((a) => a.key === accent.value) ? accent.value : 'aqua'
  // The phone's status bar and the installed app's title bar take the page's own background colour.
  requestAnimationFrame(() => {
    const background = getComputedStyle(document.body).backgroundColor
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background)
  })
}

/** Light, dark or follow the device, plus a colour theme; remembered in this browser. */
export function useTheme() {
  if (!started && import.meta.client) {
    started = true
    mode.value = (localStorage.getItem('pico-bot-theme') as ThemeMode) || 'system'
    accent.value = localStorage.getItem('pico-bot-accent') || 'aqua'
    apply()
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply)
    watch([mode, accent], () => {
      localStorage.setItem('pico-bot-theme', mode.value)
      localStorage.setItem('pico-bot-accent', accent.value)
      apply()
    })
  }
  return { mode, accent, dark }
}
