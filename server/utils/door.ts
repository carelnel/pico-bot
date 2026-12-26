// The robots' door: a second, encrypted port (8098, or DOOR_PORT) that serves paired robots and
// nothing else. It is what a robot uses when it is away from home (Tailscale Funnel or another
// tunnel is pointed here, never at the portal's port) and, when that is switched on, at home too.
//
// What makes it safe to put on the internet:
//   - only the robot routes exist here. The portal, its settings and every other /api path answer
//     "not here", whether or not the portal has a password;
//   - every request must carry a paired robot's id and secret before anything is read or run, so a
//     stranger can't start a pairing, fill the waiting list or upload anything;
//   - it speaks TLS with the server's own certificate (server/utils/cert.ts), so the stretch
//     between a tunnel and this server is encrypted too.
// Requests that pass go to the very same handlers as on the portal's port.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http'
import { createServer } from 'node:https'
import type { Server } from 'node:https'
import type { Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import type { H3Event } from 'h3'
import { doorIdentity, doorPort } from './cert'
import { kvGet, kvSet, useDb } from './db'
import { isVirtual } from './virtual'
import { acceptWake } from './wake'

/** The robot routes, spelled out: nothing with dots, encoded characters or doubled slashes gets a look-in. */
const robotRoute = /^\/api\/device\/(announce|heartbeat|report|converse|mic|speedtest|audio\/[A-Za-z0-9_-]{1,80}|firmware\/[a-z0-9_]{1,40}\.py|music\/(file|radio|noise|clip|spotify)|picture)$/
export const WAKE_PATH = '/api/device/wake'
export const WAKE_UPGRADE = 'picobot-wake'

interface DoorMark { away: boolean }
type DoorRequest = IncomingMessage & { picoDoor?: DoorMark }

/** How this request came in: undefined on the portal's port; through the door, whether from the internet. */
export function viaDoor(event: H3Event): DoorMark | undefined {
  return (event.node.req as DoorRequest).picoDoor
}

/** Tailscale marks what Funnel lets in from the internet, and removes the mark from anything that arrives carrying it. */
export const fromFunnel = (req: IncomingMessage) => Boolean(req.headers['tailscale-funnel-request'])

let server: Server | undefined
let problem: string | null = null

export function doorStatus(): { port: number; open: boolean; problem: string | null; fingerprint: string } {
  return { port: doorPort(), open: Boolean(server?.listening), problem, fingerprint: doorIdentity().fingerprint }
}

/** Proves to the portal's own test that an address leads to this very server. */
export function doorProof(nonce: string): string {
  let secret = kvGet<string>('door-secret', '')
  if (!secret) {
    secret = randomBytes(24).toString('hex')
    kvSet('door-secret', secret)
  }
  return createHmac('sha256', secret).update(nonce).digest('hex')
}

function pairedRobot(req: IncomingMessage): string | null {
  const id = String(req.headers['x-robot-id'] ?? '')
  const secret = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')
  if (!id || !secret || id.length > 64) return null
  const row = useDb().prepare('SELECT secret_hash, status FROM robots WHERE id = ?').get(id) as { secret_hash: string; status: string } | undefined
  // (The robot in the browser lives in the portal's own pages: it has no business at this door.)
  if (!row || row.status !== 'paired' || isVirtual(id)) return null
  const hash = createHash('sha256').update(secret).digest('hex')
  return row.secret_hash.length === hash.length && timingSafeEqual(Buffer.from(row.secret_hash), Buffer.from(hash)) ? id : null
}

// Wrong ids and secrets are answered slowly once there are many of them, so guessing gets nowhere
// and costs this server next to nothing.
let wrong = 0
let wrongSince = 0
let waiting = 0
function refuse(res: ServerResponse, status: number, message: string, slow = false): void {
  const send = () => {
    if (res.destroyed) return
    const body = JSON.stringify({ error: true, statusCode: status, statusMessage: message })
    res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-pico-door': '1', connection: 'close' })
    res.end(body)
  }
  if (!slow) return send()
  const now = Date.now()
  if (now - wrongSince > 60_000) {
    wrong = 0
    wrongSince = now
  }
  if (++wrong <= 20) return send()
  if (waiting >= 100) return void res.destroy()
  waiting++
  setTimeout(() => {
    waiting--
    send()
  }, 2000)
}

// Room at the door. Anybody can open a connection and then say nothing, and a few hundred of those
// would otherwise fill every place there is and leave a robot standing outside. So a connection is a
// guest until a paired robot has spoken on it: a guest gets a short while to do that, there is room
// for only so many, and when they are all taken the one who has waited longest makes way. A robot's
// own connection, once it has shown who it is, is never the one to go.
const GUEST_MS = 20_000
const MAX_GUESTS = 128
const guests = new Map<string, { socket: Socket; timer: ReturnType<typeof setTimeout> }>()
const nameOf = (socket: { remoteAddress?: string; remotePort?: number }) => `${socket.remoteAddress}|${socket.remotePort}`

function onConnection(socket: Socket): void {
  const name = nameOf(socket)
  const leave = () => {
    const guest = guests.get(name)
    if (guest?.socket !== socket) return
    clearTimeout(guest.timer)
    guests.delete(name)
  }
  const timer = setTimeout(() => socket.destroy(), GUEST_MS)
  timer.unref()
  guests.set(name, { socket, timer })
  socket.once('close', leave)
  if (guests.size > MAX_GUESTS) {
    const [longest] = guests.values()
    longest?.socket.destroy()
  }
}

/** A paired robot has spoken on this connection: it stays for as long as the robot keeps it. */
function known(req: IncomingMessage): void {
  const guest = guests.get(nameOf(req.socket))
  if (!guest) return
  clearTimeout(guest.timer)
  guests.delete(nameOf(req.socket))
}

export const doorGuests = () => guests.size

function onRequest(app: RequestListener, req: DoorRequest, res: ServerResponse): void {
  const [path = '', query = ''] = (req.url ?? '').split('?')
  res.setHeader('x-pico-door', '1')
  if (req.method === 'GET' && path === '/api/device/door') {
    // The portal's "Test" asks this of the away address: is it this server's door at the other end?
    const nonce = new URLSearchParams(query).get('n') ?? ''
    const body = JSON.stringify({ door: true, proof: /^[0-9a-f]{16,64}$/.test(nonce) ? doorProof(nonce) : null })
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store', connection: 'close' })
    return void res.end(body)
  }
  if (!robotRoute.test(path)) return refuse(res, 404, 'Not here.')
  if (!pairedRobot(req)) return refuse(res, 401, 'This door is for paired robots.', true)
  known(req)
  req.picoDoor = { away: fromFunnel(req) }
  app(req, res)
}

function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
  const [path = '', query = ''] = (req.url ?? '').split('?')
  const wants = String(req.headers.upgrade ?? '').toLowerCase()
  const nonce = new URLSearchParams(query).get('n') ?? ''
  if (path === WAKE_PATH && wants === WAKE_UPGRADE && /^[0-9a-f]{16,64}$/.test(nonce)) {
    // The portal's "Test": does a connection that stays open make it through the tunnel?
    socket.end(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: ${WAKE_UPGRADE}\r\n\r\n${JSON.stringify({ door: true, proof: doorProof(nonce) })}\n`)
    return
  }
  if (path !== WAKE_PATH || wants !== WAKE_UPGRADE || !pairedRobot(req)) {
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    return
  }
  known(req)
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: ${WAKE_UPGRADE}\r\n\r\n`)
  // From here on it is the wake word connection exactly as on port 8097, hello line and all.
  acceptWake(socket as import('node:net').Socket, head)
}

export function startDoor(app: RequestListener): void {
  if (server || process.env.PICO_BOT_DOOR === 'off') return
  let id
  try {
    id = doorIdentity()
  } catch (error) {
    problem = `The door's certificate could not be made: ${(error as Error).message}`
    console.error(`[door] ${problem}`)
    return
  }
  server = createServer({ key: id.key, cert: id.cert, minVersion: 'TLSv1.2', handshakeTimeout: GUEST_MS }, (req, res) => onRequest(app, req, res))
  server.on('connection', onConnection)
  server.on('upgrade', onUpgrade)
  // A robot keeps one connection open and checks in on it every couple of seconds.
  server.keepAliveTimeout = 75_000
  server.headersTimeout = 30_000
  server.maxConnections = 256
  server.on('error', (error) => {
    problem = `Port ${doorPort()} could not be opened: ${error.message}`
    console.error(`[door] ${problem}`)
    server = undefined
  })
  server.listen(doorPort(), process.env.DOOR_HOST || '0.0.0.0')
}
