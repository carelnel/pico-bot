import type { Settings, SettingsSection } from '~~/shared/settings'

type PublicSettings = Settings & { secretsSet: Record<string, boolean>; serverTimeZone?: string }
const settings = ref<PublicSettings | null>(null)

/** The portal's settings, shared by every page, with a save per section. */
export function useSettings() {
  async function load() {
    const s = await api<PublicSettings>('/api/settings')
    if (s) settings.value = s
    return s
  }
  async function save<K extends SettingsSection>(section: K, value: Partial<Settings[K]>, quiet = false) {
    const s = await api<PublicSettings>(`/api/settings/${section}`, { method: 'PUT', body: value })
    if (s) {
      settings.value = s
      if (!quiet) useToast().good('Saved. Robots pick it up within a few seconds.')
    }
    return s
  }
  if (!settings.value && import.meta.client) load()
  return { settings, load, save }
}
