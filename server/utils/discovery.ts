// Robots that broadcast a hello on the local network. A robot whose saved server address doesn't
// answer (the server moved, or the address was typed wrong) broadcasts on UDP; this server answers
// with its own address, so the robot can find it without being re-flashed.
import { createSocket } from 'node:dgram'
import type { Socket } from 'node:dgram'
import { networkInterfaces } from 'node:os'
import { DISCOVERY_PORT } from '../../shared/protocol'

export interface HeardRobot {
  id: string
  name?: string
  board?: string
  ip: string
  at: string
}

const heard = new Map<string, HeardRobot>()
let socket: Socket | undefined

export function heardRobots(): HeardRobot[] {
  const cutoff = Date.now() - 2 * 60_000
  for (const [id, robot] of heard) if (Date.parse(robot.at) < cutoff) heard.delete(id)
  return [...heard.values()]
}

/** This server's address as seen from a robot at `peer`: the local IPv4 address on the same network. */
export function ownAddressFor(peer: string): string | undefined {
  const all = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal) as { address: string; netmask: string }[]
  const toInt = (ip: string) => ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0
  const same = all.find((a) => ((toInt(a.address) & toInt(a.netmask)) >>> 0) === ((toInt(peer) & toInt(a.netmask)) >>> 0))
  return (same ?? all[0])?.address
}

export function serverUrlFor(peer: string): string | undefined {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '')
  const address = ownAddressFor(peer)
  return address ? `http://${address}:${process.env.PORT || 3000}` : undefined
}

export function startDiscovery(): void {
  if (socket || process.env.PICO_BOT_DISCOVERY === 'off') return
  socket = createSocket({ type: 'udp4', reuseAddr: true })
  socket.on('message', (message, info) => {
    let hello: { type?: string; id?: string; name?: string; board?: string }
    try {
      hello = JSON.parse(message.toString('utf8'))
    } catch {
      return
    }
    if (hello.type !== 'picobot.hello' || typeof hello.id !== 'string') return
    if (heard.size >= 200 && !heard.has(hello.id)) heardRobots()
    if (heard.size >= 200 && !heard.has(hello.id)) return
    heard.set(hello.id.slice(0, 64), { id: hello.id.slice(0, 64), name: typeof hello.name === 'string' ? hello.name.slice(0, 40) : undefined, board: typeof hello.board === 'string' ? hello.board.slice(0, 40) : undefined, ip: info.address, at: new Date().toISOString() })
    const url = serverUrlFor(info.address)
    if (!url) return
    const answer = Buffer.from(JSON.stringify({ type: 'picobot.server', url, protocol: 1 }))
    socket?.send(answer, info.port, info.address)
  })
  socket.on('error', (error) => {
    console.warn(`Robot discovery on UDP ${DISCOVERY_PORT} is off: ${error.message}`)
    socket?.close()
    socket = undefined
  })
  socket.bind(DISCOVERY_PORT, () => socket?.setBroadcast(true))
}
