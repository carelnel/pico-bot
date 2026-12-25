import type { Settings, SettingsSection } from '~~/shared/settings'
import type { RobotSettings } from '~~/shared/robotSettings'
import { isRobotSection, withRobot } from '~~/shared/robotSettings'

type PublicSettings = Settings & { secretsSet: Record<string, boolean>; serverTimeZone?: string; robots: Record<string, RobotSettings> }

/** As the server keeps them: what the house shares (and what a new robot starts with), and beside it each robot's own values. */
const saved = shallowRef<PublicSettings | null>(null)

const PICKED_KEY = 'pico-robot'
/** The robot picked last in this browser. It may be gone by now. */
const picked = ref('')
if (import.meta.client) picked.value = localStorage.getItem(PICKED_KEY) ?? ''

/** The robot whose settings the portal shows: the one picked, or else the first. Null while there is none. */
export const currentRobotId = computed<string | null>(() => {
  const ids = Object.keys(saved.value?.robots ?? {})
  return ids.includes(picked.value) ? picked.value : ids[0] ?? null
})
/** Without asking anything; see useCurrentRobot().pick for the polite way. */
export function setCurrentRobot(id: string) {
  picked.value = id
  localStorage.setItem(PICKED_KEY, id)
}

// Putting a robot's values over the shared ones checks each of them, and a page may ask for every card it draws.
const worked = new WeakMap<object, Map<string, PublicSettings>>()
/** Everything that holds for one robot. */
export function settingsOf(id: string | null): PublicSettings | null {
  const all = saved.value
  if (!all || !id) return all
  if (!worked.has(all)) worked.set(all, new Map())
  const known = worked.get(all)!
  if (!known.has(id)) known.set(id, withRobot(all, all.robots[id]))
  return known.get(id)!
}

/**
 * The portal's settings, with a save per section: those of the robot that is picked now, and what
 * all robots share. Saving puts each value where it belongs.
 *
 * `hold` is for the pages that edit a robot's settings: such a page belongs to the robot it was
 * opened for. When another one is picked the page is opened afresh, and until the old one is off
 * the screen it must not show, or save to, the new robot.
 */
export function useSettings(options: { hold?: boolean } = {}) {
  const held = ref<string | null>(options.hold ? currentRobotId.value : null)
  if (options.hold && !held.value) watch(currentRobotId, (id) => (held.value ??= id), { flush: 'sync' })
  const robotId = computed(() => (options.hold ? held.value : currentRobotId.value))
  const settings = computed(() => settingsOf(robotId.value))

  async function load() {
    const s = await api<PublicSettings>('/api/settings')
    if (s) saved.value = s
    return settings.value
  }
  async function save<K extends SettingsSection>(section: K, value: Partial<Settings[K]>, quiet = false) {
    const id = isRobotSection(section) ? robotId.value : null
    const s = await api<PublicSettings>(`/api/settings/${section}`, { method: 'PUT', body: value, query: id ? { robot: id } : {} })
    if (s) {
      saved.value = s
      if (!quiet) useToast().good('Saved. It takes effect within a few seconds.')
    }
    return s && settings.value
  }
  if (!saved.value && import.meta.client) load()
  return { settings, robotId, load, save }
}
