import type { SettingsSection } from '../../../shared/settings'
import { getRobot } from '../../utils/robots'
import { publicSettings, updateSection } from '../../utils/settings'

// Saves (part of) one section. With ?robot=<id>, what belongs to a robot is saved for that one
// alone; without it, for every robot. What the house shares is the same either way.
export default defineEventHandler(async (event) => {
  const section = getRouterParam(event, 'section') as SettingsSection
  const body = await readBody(event)
  if (!body || typeof body !== 'object') throw createError({ statusCode: 400, statusMessage: 'Send the settings as JSON.' })
  // Home Assistant's address and token belong together: connecting saves them, and only when they work.
  if (section === 'home') {
    delete body.url
    delete body.token
  }
  const robot = getQuery(event).robot
  updateSection(section, body, robot ? getRobot(String(robot)).id : null)
  return publicSettings()
})
