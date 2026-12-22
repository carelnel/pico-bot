import { requestServerUpdate } from '../../utils/updates'

// Starts "pico-bot update" on the server, through the helper the installer set up.
export default defineEventHandler(() => {
  requestServerUpdate()
  return { ok: true }
})
