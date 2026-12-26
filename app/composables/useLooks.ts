import type { Look } from '~~/shared/looks'

const list = ref<Look[] | null>(null)

/** The whole looks that were saved (shared/looks.ts), the same list for every robot. */
export function useLooks() {
  const { load } = useSettings()
  async function refresh() {
    list.value = (await api<Look[]>('/api/looks')) ?? list.value
  }
  /** Puts it on a robot. The settings it changes are fetched again, so every picture of the robot follows. */
  async function wear(look: Look, robotId: string | null) {
    const ok = await api<Look>(`/api/looks/${look.id}/wear`, { method: 'POST', body: { robotId } })
    if (ok) await load()
    return Boolean(ok)
  }
  // (Not on a guest's Remote: looks are the owner's to change.)
  if (!list.value && import.meta.client && !useIsGuest().value) void refresh()
  return { looks: list, refresh, wear }
}
