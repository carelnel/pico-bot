import type { SettingsSection } from '../../../shared/settings'
import { publicSettings, updateSection } from '../../utils/settings'

export default defineEventHandler(async (event) => {
  const section = getRouterParam(event, 'section') as SettingsSection
  const body = await readBody(event)
  if (!body || typeof body !== 'object') throw createError({ statusCode: 400, statusMessage: 'Send the settings as JSON.' })
  return publicSettings(updateSection(section, body))
})
