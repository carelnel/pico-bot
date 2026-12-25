/**
 * Something on the page that would be lost: asked before another robot takes the page's place, as
 * before leaving it. Answers whether to go ahead.
 */
type Guard = () => Promise<boolean> | boolean
const guards = new Set<Guard>()
export function useLeaveGuard(guard: Guard) {
  onMounted(() => guards.add(guard))
  onBeforeUnmount(() => guards.delete(guard))
}
/** True when nothing on the page minds. */
export async function mayLeave(): Promise<boolean> {
  for (const guard of [...guards]) if (!(await guard())) return false
  return true
}

/** The robot the portal is about right now: whose settings the pages show, and who the remote talks to. */
export function useCurrentRobot() {
  const { robots } = useRobots()
  const { load } = useSettings()
  const robot = computed(() => robots.value?.find((r) => r.id === currentRobotId.value) ?? null)
  /** "Pico", or a name to use while there is no robot yet. */
  const name = computed(() => robot.value?.name || settingsOf(currentRobotId.value)?.ai.robotName || 'your robot')

  /** Makes another robot the current one, after asking about unsaved changes. */
  async function pick(id: string): Promise<boolean> {
    if (id === currentRobotId.value) return true
    if (!(await mayLeave())) return false
    setCurrentRobot(id)
    // One that was paired a moment ago: its settings are not here yet.
    if (currentRobotId.value !== id) await load()
    return true
  }
  return { robots, robot, robotId: currentRobotId, name, pick }
}
