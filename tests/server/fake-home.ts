// A stand-in for Home Assistant: the connection its own pages use (just enough of a WebSocket to
// answer the seven questions a robot has) and the plain addresses for looking and switching.
import { createHash } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { rawHome } from '../home'

export interface FakeHome {
  url: string
  token: string
  states: typeof rawHome.states
  entities: typeof rawHome.entities
  /** What was switched: the service, and what was sent along. */
  calls: { service: string; body: Record<string, unknown> }[]
  /** Every token it was shown, right or wrong. */
  tokens: string[]
  /** Services that go wrong. */
  broken: string[]
  close: () => void
}

function frame(text: string): Buffer {
  const body = Buffer.from(text)
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.alloc(body.length < 65536 ? 4 : 10)
  if (body.length >= 126) {
    head[0] = 0x81
    head[1] = body.length < 65536 ? 126 : 127
    if (body.length < 65536) head.writeUInt16BE(body.length, 2)
    else head.writeBigUInt64BE(BigInt(body.length), 2)
  }
  return Buffer.concat([head, body])
}

export async function fakeHome(token = 'the-right-token'): Promise<FakeHome> {
  const states = structuredClone(rawHome.states)
  const entities = structuredClone(rawHome.entities)
  const sockets = new Set<Socket>()
  const server = http.createServer((req, res) => {
    const given = String(req.headers.authorization ?? '').replace(/^Bearer /, '')
    home.tokens.push(given)
    const send = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (given !== home.token) return send(401, { message: 'no' })
    const path = decodeURIComponent(req.url!)
    const one = /^\/api\/states\/(.+)$/.exec(path)
    if (one) {
      const s = home.states.find((x) => x.entity_id === one[1])
      return s ? send(200, s) : send(404, { message: 'Entity not found.' })
    }
    if (path === '/api/states') return send(200, home.states)
    let body = ''
    req.on('data', (d: Buffer) => (body += d.toString()))
    req.on('end', () => {
      const service = path.replace('/api/services/', '').replace('/', '.')
      if (home.broken.includes(service)) return send(500, { message: 'broken' })
      const sent = JSON.parse(body) as Record<string, unknown>
      home.calls.push({ service, body: sent })
      for (const s of home.states) {
        if (!(sent.entity_id as string[]).includes(s.entity_id)) continue
        if (service.endsWith('.turn_on')) s.state = 'on'
        if (service.endsWith('.turn_off')) s.state = 'off'
      }
      send(200, [])
    })
  })
  server.on('connection', (s) => {
    sockets.add(s)
    s.on('close', () => sockets.delete(s))
  })
  server.on('upgrade', (req, socket) => {
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    const tell = (m: unknown) => socket.write(frame(JSON.stringify(m)))
    tell({ type: 'auth_required', ha_version: '2026.12.3' })
    let buffer = Buffer.alloc(0)
    socket.on('error', () => {})
    socket.on('data', (d: Buffer) => {
      buffer = Buffer.concat([buffer, d])
      while (buffer.length >= 6) {
        const short = buffer[1]! & 127
        const [size, at] = short === 126 ? [buffer.readUInt16BE(2), 4] : [short, 2]
        if (buffer.length < at + 4 + size) return
        const mask = buffer.subarray(at, at + 4)
        const data = Buffer.from(buffer.subarray(at + 4, at + 4 + size).map((b, i) => b ^ mask[i % 4]!))
        const kind = buffer[0]! & 15
        buffer = buffer.subarray(at + 4 + size)
        if (kind === 8) return void socket.end()
        if (kind !== 1) continue
        const m = JSON.parse(data.toString()) as { id: number; type: string; access_token?: string; entity_ids?: string[] }
        if (m.type === 'auth') {
          home.tokens.push(m.access_token ?? '')
          tell(m.access_token === home.token ? { type: 'auth_ok', ha_version: '2026.12.3' } : { type: 'auth_invalid', message: 'Invalid access token' })
          continue
        }
        const answers: Record<string, unknown> = {
          'get_states': home.states, 'config/entity_registry/list': home.entities, 'config/device_registry/list': rawHome.devices, 'config/area_registry/list': rawHome.areas,
          'config/floor_registry/list': rawHome.floors, 'get_config': { location_name: 'Test house' },
          'config/entity_registry/get_entries': Object.fromEntries((m.entity_ids ?? []).map((id) => [id, { aliases: id === 'light.reading' ? [null, 'Grandma\'s lamp'] : [] }])),
        }
        tell(m.type in answers ? { id: m.id, type: 'result', success: true, result: answers[m.type] } : { id: m.id, type: 'result', success: false, error: { message: 'Unknown command.' } })
      }
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const home: FakeHome = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token, states, entities, calls: [], tokens: [], broken: [],
    close: () => {
      server.close()
      for (const s of sockets) s.destroy()
    },
  }
  return home
}
