import type { RobotSummary } from '~~/shared/protocol'

/** Every paired robot, real ones first. Kept up to date by the layout; a page that wants it fresher asks more often. */
const robots = ref<RobotSummary[] | null>(null)

export function useRobots() {
  async function refresh() {
    const r = await $fetch<RobotSummary[]>('/api/robots').catch(() => null)
    if (r) robots.value = [...r].sort((a, b) => Number(Boolean(a.virtual)) - Number(Boolean(b.virtual)))
    return r
  }
  return { robots, refresh }
}
