import { HOUSE_RULES_ID } from '../../../shared/personality'
import { getSettings, updateSection } from '../../utils/settings'
import { listPersonalities, removePersonality } from '../../utils/personality'
import { listRobots, robotOverrides, updateRobot } from '../../utils/robots'

// Deletes a personality the person wrote, or puts an edited built-in one back the way it shipped.
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  await removePersonality(id)
  if (id !== HOUSE_RULES_ID && !(await listPersonalities()).some((p) => p.id === id)) {
    // It's gone for good: robots that used it go back to the shared personality.
    if (getSettings().ai.personality === id) updateSection('ai', { personality: 'pico' })
    for (const robot of listRobots()) {
      const overrides = robotOverrides(robot.id)
      if (overrides.personality === id) updateRobot(robot.id, { overrides: { ...overrides, personality: undefined } })
    }
  }
  return { ok: true }
})
