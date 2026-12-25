// A stand-in for a Measurement Lab test server, for the tests: the two ndt7 WebSockets
// (/ndt/v7/download and /ndt/v7/upload) at a speed you choose, and the list that names it
// (/v2/nearest/ndt/ndt7). It speaks just enough WebSocket for that, with nothing to install.
//
//   const fake = await startFakeNdt({ down: 80, up: 20 })     // megabits a second
//   PICO_BOT_SPEEDTEST_URL=fake.locate  (or fake.ws to skip the list)
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'

const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function frame(opcode, payload) {
  const n = payload.length
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x80 | opcode, 127]), Buffer.alloc(8)])
  if (n >= 65536) head.writeBigUInt64BE(BigInt(n), 2)
  return Buffer.concat([head, payload])
}

/** Counts what a client sends (masked frames) without keeping it, and notices its goodbye. */
function reader(onBytes, onClose) {
  let need = 0     // payload bytes of the current frame still to come
  let head = Buffer.alloc(0)
  let opcode = 0
  return (chunk) => {
    while (chunk.length) {
      if (need) {
        const take = Math.min(need, chunk.length)
        need -= take
        if (opcode === 1 || opcode === 2 || opcode === 0) onBytes(take)
        chunk = chunk.subarray(take)
        continue
      }
      head = Buffer.concat([head, chunk])
      if (head.length < 2) return
      const short = head[1] & 127
      const size = 2 + (short === 126 ? 2 : short === 127 ? 8 : 0) + (head[1] & 128 ? 4 : 0)
      if (head.length < size) return
      opcode = head[0] & 15
      need = short === 126 ? head.readUInt16BE(2) : short === 127 ? Number(head.readBigUInt64BE(2)) : short
      chunk = head.subarray(size)
      head = Buffer.alloc(0)
      if (opcode === 8) onClose()
    }
  }
}

/**
 * @param {{ down?: number, up?: number, seconds?: number, rtt?: number, refuse?: boolean, reports?: number }} how
 * down/up in megabits a second; `seconds` is how long the download lasts; `refuse` turns every test away.
 */
export async function startFakeNdt(how = {}) {
  const { down = 80, up = 20, seconds = 10, rtt = 12 } = how
  const seen = { downloads: 0, uploads: 0, protocols: [], queries: [], located: 0 }
  const sockets = new Set()
  const server = createServer((req, res) => {
    if (req.url.startsWith('/v2/nearest/ndt/ndt7')) {
      seen.located++
      const { port } = server.address()
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ results: [{ machine: 'fake', location: { city: 'Johannesburg', country: 'ZA' }, urls: {
        'ws:///ndt/v7/download': `ws://127.0.0.1:${port}/ndt/v7/download?access_token=t`,
        'ws:///ndt/v7/upload': `ws://127.0.0.1:${port}/ndt/v7/upload?access_token=t`,
      } }] }))
      return
    }
    res.statusCode = 404
    res.end()
  })
  server.on('upgrade', (req, socket) => {
    const path = req.url.split('?')[0]
    const protocol = req.headers['sec-websocket-protocol']
    seen.protocols.push(protocol)
    seen.queries.push(req.url.split('?')[1] ?? '')
    if (how.refuse || protocol !== 'net.measurementlab.ndt.v7' || !/^\/ndt\/v7\/(download|upload)$/.test(path)) {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
      return
    }
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + MAGIC).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: ${protocol}\r\n\r\n`)
    sockets.add(socket)
    socket.on('error', () => {})
    const start = Date.now()
    const timers = []
    const stop = () => {
      timers.forEach(clearInterval)
      sockets.delete(socket)
    }
    socket.on('close', stop)
    if (path.endsWith('download')) {
      seen.downloads++
      const piece = Buffer.alloc(Math.max(1024, Math.round(down * 1e6 / 8 / 50)))   // 50 pieces a second
      let sent = 0
      socket.on('data', reader(() => {}, () => socket.end(frame(8, Buffer.from([3, 232])))))
      timers.push(setInterval(() => {
        if (Date.now() - start >= seconds * 1000) {
          stop()
          socket.end(frame(8, Buffer.from([3, 232])))
          return
        }
        // Never ahead of the speed asked for, however late the timer runs.
        while (sent < (Date.now() - start) / 1000 * down * 1e6 / 8 && socket.writableLength < 4 * piece.length) {
          socket.write(frame(2, piece))
          sent += piece.length
        }
      }, 20))
      timers.push(setInterval(() => socket.write(frame(1, Buffer.from(JSON.stringify({ TCPInfo: { MinRTT: rtt * 1000, ElapsedTime: (Date.now() - start) * 1000 } })))), 250))
    } else {
      seen.uploads++
      let got = 0
      let allowed = 0
      socket.on('data', reader((n) => {
        got += n
        // It only takes what the line would have carried: the rest waits at the sender.
        if (got > allowed) socket.pause()
      }, () => {
        stop()
        socket.end(frame(8, Buffer.from([3, 232])))
      }))
      timers.push(setInterval(() => {
        allowed = (Date.now() - start) / 1000 * up * 1e6 / 8
        if (got <= allowed) socket.resume()
      }, 10))
      let reports = 0
      timers.push(setInterval(() => {
        // `reports`: how many times it says what arrived before it goes quiet (real test servers have been seen to stop after one).
        if (how.reports !== undefined && reports >= how.reports) return
        reports++
        socket.write(frame(1, Buffer.from(JSON.stringify({ TCPInfo: { BytesReceived: got, ElapsedTime: (Date.now() - start) * 1000 } }))))
      }, 250))
    }
  })
  await new Promise((resolve) => server.listen(how.port ?? 0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    port,
    seen,
    /** How it behaves, which a test may change between runs. */
    how,
    ws: `ws://127.0.0.1:${port}`,
    locate: `http://127.0.0.1:${port}/v2/nearest/ndt/ndt7`,
    close: () => new Promise((resolve) => {
      for (const s of sockets) s.destroy()
      server.close(resolve)
    }),
  }
}
