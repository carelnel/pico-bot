import { listRobots } from '../../../../utils/robots'
import { baseSettings, settingsFor, updateBase, updateSection } from '../../../../utils/settings'
import { speechJson } from '../../../../utils/speech'

export default defineEventHandler(async (event) => {
  const file = getRouterParam(event, 'file')!
  const result = await speechJson(`/wake/models/custom/${encodeURIComponent(file)}`, { method: 'DELETE' })
  // Robots that listened for it go back to one that is always there.
  const gone = `custom:${file}`
  if (baseSettings().wake.model === gone) updateBase('wake', { model: 'hey_jarvis' })
  for (const robot of listRobots()) if (settingsFor(robot.id).wake.model === gone) updateSection('wake', { model: 'hey_jarvis' }, robot.id)
  return result
})
