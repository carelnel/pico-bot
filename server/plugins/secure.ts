import { toNodeListener } from 'h3'
import { startSecurePortal } from '../utils/secure'

// The portal's secure address (8099), for the virtual robot's microphone. Off until switched on.
export default defineNitroPlugin((nitroApp) => {
  startSecurePortal(toNodeListener(nitroApp.h3App))
})
