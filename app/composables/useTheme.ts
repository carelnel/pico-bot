export type ThemeMode = 'light' | 'dark' | 'system'
export const accents = [
  { key: 'aqua', label: 'Aqua', swatch: '#3cc3ef' },
  { key: 'violet', label: 'Violet', swatch: '#8f63f5' },
  { key: 'sunset', label: 'Sunset', swatch: '#f59342' },
  { key: 'mint', label: 'Mint', swatch: '#2fcf9b' },
  { key: 'rose', label: 'Rose', swatch: '#ec4f78' },
] as const

const mode = ref<ThemeMode>('system')
const accent = ref<string>('aqua')
let started = false

function apply() {
  const dark = mode.value === 'dark' || (mode.value === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.dataset.accent = accent.value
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
  return { mode, accent }
}
