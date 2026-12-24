// The portal's secure address: the same portal on a second port (8099, or SECURE_PORT), over https
// with the server's own certificate. It exists for one reason: browsers only let a page use the
// microphone when the page is "secure", and http://192.168.x.x is not. The virtual robot needs the
// microphone to be talked to.
//
// It is off until somebody switches it on in the portal (the Virtual robot page). The certificate is
// the one the robots' door uses, made by this server and signed by nobody, so a browser shows a
// warning the first time; that is expected and said on the page. It is the portal exactly as on its
// usual port: the same password (if one is set), the same checks, and what Tailscale Funnel lets in
// from the internet is turned away here too.
import type { RequestListener } from 'node:http'
import { createServer } from 'node:https'
import type { Server } from 'node:https'
import { doorIdentity } from './cert'
import { kvGet, kvSet } from './db'

export const SECURE_PORT = 8099
export const securePort = () => Number(process.env.SECURE_PORT) || SECURE_PORT
/** PICO_BOT_SECURE_PORTAL=off in the env file: it can't be switched on from the portal. */
export const secureAllowed = () => process.env.PICO_BOT_SECURE_PORTAL !== 'off'
export const secureWanted = () => secureAllowed() && kvGet<boolean>('secure-portal', false)

let app: RequestListener | undefined
let server: Server | undefined
let problem: string | null = null

export function secureStatus(): { allowed: boolean; wanted: boolean; open: boolean; port: number; problem: string | null; fingerprint: string | null } {
  let fingerprint: string | null = null
  try {
    fingerprint = doorIdentity().fingerprint
  } catch { /* said when it is switched on */ }
  return { allowed: secureAllowed(), wanted: secureWanted(), open: Boolean(server?.listening), port: securePort(), problem, fingerprint }
}

function open(): Promise<void> {
  return new Promise((done) => {
    if (server || !app) return done()
    let id
    try {
      id = doorIdentity()
    } catch (error) {
      problem = `The certificate could not be made: ${(error as Error).message}`
      return done()
    }
    const s = createServer({ key: id.key, cert: id.cert, minVersion: 'TLSv1.2' }, app)
    s.headersTimeout = 30_000
    s.maxConnections = 256
    s.on('error', (error) => {
      problem = `Port ${securePort()} could not be opened: ${error.message}`
      console.error(`[secure portal] ${problem}`)
      if (server === s) server = undefined
      done()
    })
    s.listen(securePort(), process.env.SECURE_HOST || process.env.HOST || '0.0.0.0', () => {
      problem = null
      done()
    })
    server = s
  })
}

function close(): Promise<void> {
  return new Promise((done) => {
    const s = server
    server = undefined
    problem = null
    if (!s) return done()
    s.close(() => done())
    // Pages that are open on it would hold it up for as long as they keep their connections.
    s.closeAllConnections()
  })
}

/** At start: remembers the portal's own handler, and opens the secure address if it was switched on. */
export function startSecurePortal(listener: RequestListener): void {
  app = listener
  if (secureWanted()) void open()
}

/** Switched on or off in the portal; takes effect at once. */
export async function setSecurePortal(on: boolean): Promise<ReturnType<typeof secureStatus>> {
  if (on && !secureAllowed()) throw createError({ statusCode: 403, statusMessage: 'The secure address is switched off on this server (PICO_BOT_SECURE_PORTAL=off in its env file).' })
  kvSet('secure-portal', on ? true : null)
  if (on) await open()
  else await close()
  return secureStatus()
}
