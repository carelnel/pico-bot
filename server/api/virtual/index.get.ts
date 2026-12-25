import { FIRMWARE_VERSION } from '../../utils/firmware'
import { getRobot } from '../../utils/robots'
import { secureStatus } from '../../utils/secure'
import { virtualIdentity } from '../../utils/virtual'

// What the Virtual robot page needs to know before it starts: whether a virtual robot has been
// made, and where the portal can be opened securely (for the microphone).
export default defineEventHandler(() => {
  const me = virtualIdentity()
  return {
    robot: me ? getRobot(me.id) : null,
    firmware: FIRMWARE_VERSION,
    secure: secureStatus(),
  }
})
