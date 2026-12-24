import { networkInterfaces } from 'node:os'
import { lastAwayTest } from '../../utils/away'
import { doorStatus } from '../../utils/door'
import { listRobots } from '../../utils/robots'
import { compareVersions } from '../../utils/updates'

// What the "Away from home" page shows: the door, this server's address on the home network (for
// the tunnel command), the last test, and how each robot is connected right now.
export default defineEventHandler(() => {
  const addresses = (Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal) as { address: string }[]).map((a) => a.address)
  return {
    door: doorStatus(),
    addresses,
    test: lastAwayTest(),
    robots: listRobots('paired').filter((r) => !r.virtual).map((r) => ({
      id: r.id,
      name: r.name,
      online: r.online,
      firmware: r.firmware,
      /** Firmware from 0.12 knows the away address and encryption. */
      able: /^\d/.test(r.firmware ?? '') && compareVersions(r.firmware!, '0.12.0') >= 0,
      link: r.online ? (r.state.link ?? 'home') : null,
      secure: r.online ? Boolean(r.state.secure) : null,
      tlsMs: r.state.tlsMs ?? null,
      ssid: r.state.ssid ?? null,
      networks: r.state.networks ?? [],
    })),
  }
})
