import { FIRMWARE_VERSION } from '../../utils/firmware'
import { getRobot } from '../../utils/robots'
import { ensureVirtual, startVirtualSession } from '../../utils/virtual'

// Switching the virtual robot on in this browser tab. The first time, the robot is made (paired
// from the start: being in the portal is the proof a pairing code gives for a real one). The page
// gets its id and secret and from then on talks to the robot routes like any robot would.
// Whichever page asked last is the robot's body; an earlier one is told to stop at its next check-in.
export default defineEventHandler(() => {
  const me = ensureVirtual(FIRMWARE_VERSION)
  return { id: me.id, secret: me.secret, session: startVirtualSession(me.id), firmware: FIRMWARE_VERSION, robot: getRobot(me.id) }
})
