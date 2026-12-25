import { HOUSE_RULES_ID } from '../../../shared/personality'
import { baseSettings, settingsFor, updateBase, updateSection } from '../../utils/settings'
import { listPersonalities, removePersonality } from '../../utils/personality'
import { listRobots } from '../../utils/robots'

// Deletes a personality the person wrote, or puts an edited built-in one back the way it shipped.
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  await removePersonality(id)
  if (id !== HOUSE_RULES_ID && !(await listPersonalities()).some((p) => p.id === id)) {
    // It's gone for good: robots that used it go back to Pico.
    if (baseSettings().ai.personality === id) updateBase('ai', { personality: 'pico' })
    for (const robot of listRobots()) if (settingsFor(robot.id).ai.personality === id) updateSection('ai', { personality: 'pico' }, robot.id)
  }
  return { ok: true }
})
