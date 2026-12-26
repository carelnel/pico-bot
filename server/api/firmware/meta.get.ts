import { boards, pinDefs } from '../../../shared/boards'
import { serverUrlFor } from '../../utils/discovery'
import { FIRMWARE_VERSION, firmwareFiles } from '../../utils/firmware'
import { securePort } from '../../utils/secure'

// What the firmware page needs: boards, pins, and the address robots should use to reach this server.
export default defineEventHandler((event) => {
  const host = getRequestHost(event, { xForwardedHost: true })
  const fromBrowser = `${getRequestProtocol(event, { xForwardedProto: true })}://${host}`
  // A browser on "localhost" would give the robot an address it can't reach; use the network address.
  const local = /^(localhost|127\.|\[::1\])/.test(host)
  // The portal's secure address is for browsers only (its certificate is signed by nobody): robots use the usual one.
  const socket = event.node.req.socket as { encrypted?: boolean; localPort?: number }
  const usual = socket.encrypted && socket.localPort === securePort() ? `http://${getRequestURL(event, { xForwardedHost: true }).hostname}:${process.env.PORT || 3000}` : fromBrowser
  const suggested = process.env.PUBLIC_URL || (local ? serverUrlFor('192.168.0.1') : undefined) || usual
  return { boards, pinDefs, files: [...firmwareFiles, 'config.py', 'chest_frames.py', 'face_data.py', 'moves_data.py', 'season_data.py', 'clock_data.py', 'startup_data.py', 'setup_data.py'], version: FIRMWARE_VERSION, serverUrl: suggested }
})
