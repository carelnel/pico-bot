import { getSettings, updateSection } from '../../../../utils/settings'
import { speechJson } from '../../../../utils/speech'

export default defineEventHandler(async (event) => {
  const file = getRouterParam(event, 'file')!
  const result = await speechJson(`/wake/models/custom/${encodeURIComponent(file)}`, { method: 'DELETE' })
  if (getSettings().wake.model === `custom:${file}`) updateSection('wake', { model: 'hey_jarvis' })
  return result
})
