import { makeBackup } from '../../utils/backup'

// One file with everything that makes this server yours. It holds your AI key, so keep it somewhere safe.
export default defineEventHandler((event) => {
  const version = useRuntimeConfig().public.version as string
  setHeader(event, 'content-type', 'application/json')
  setHeader(event, 'content-disposition', `attachment; filename="pico-bot-backup-${new Date().toISOString().slice(0, 10)}.json"`)
  return makeBackup(version)
})
