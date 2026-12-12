import { speechJson } from '../../utils/speech'
import { wakePort, wakeSessions } from '../../utils/wake'

// Wake word models the speech service has, and which robots are streaming right now.
export default defineEventHandler(async () => {
  const models = await speechJson<{ models: { key: string; label: string; builtIn: boolean; installed: boolean; sizeKb?: number }[]; available: boolean }>('/wake/models').catch(() => null)
  return { speechOnline: !!models, available: models?.available ?? false, models: models?.models ?? [], sessions: wakeSessions(), port: wakePort() }
})
