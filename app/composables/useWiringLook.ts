import { readLook, usualColor } from '~~/shared/wires'
import type { WiringLook } from '~~/shared/wires'

const STORE = 'pico-bot-wiring'

/** The wiring picture as this person likes it: their wires' colours and which way round the board lies. Kept in the browser, like the rest of Build & flash. */
export function useWiringLook() {
  const look = useState<WiringLook>('wiring-look', () => ({ turn: 0, colors: {} }))
  const set = (raw: unknown) => {
    look.value = readLook(raw)
    localStorage.setItem(STORE, JSON.stringify(look.value))
  }
  const load = () => {
    try {
      look.value = readLook(JSON.parse(localStorage.getItem(STORE) ?? '{}'))
    } catch { /* not ours, or cut off */ }
  }
  const turn = computed({ get: () => look.value.turn, set: (t) => set({ ...look.value, turn: t }) })
  const colorOf = (key: string) => look.value.colors[key] ?? usualColor(key)
  /** Without a colour the wire goes back to the usual one of its part. */
  function paint(key: string, color?: string) {
    const { [key]: _, ...others } = look.value.colors
    set({ ...look.value, colors: color ? { ...others, [key]: color } : others })
  }
  const anyPicked = computed(() => Object.keys(look.value.colors).length > 0)
  const clearColors = () => set({ ...look.value, colors: {} })
  return { look, set, load, turn, colorOf, paint, anyPicked, clearColors }
}
