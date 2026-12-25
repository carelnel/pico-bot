// The least of a WebSocket server that Node's own WebSocket client will talk to, for stand-in
// speech services in tests (Node has a client built in, but no server). Text and binary messages
// up to 4 GB, no extensions, no fragments.
import { createHash } from 'node:crypto'

/** Call from an http server's 'upgrade' event. Returns { send(text), close(), onMessage, onClose }. */
export function acceptWebSocket(req, socket) {
  const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  const peer = { onMessage: () => {}, onClose: () => {}, closed: false }
  const frame = (opcode, payload) => {
    const n = payload.length
    const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x80 | opcode, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b })()])
    if (!socket.destroyed) socket.write(Buffer.concat([head, payload]))
  }
  peer.send = (text) => frame(1, Buffer.from(text))
  peer.close = () => {
    if (peer.closed) return
    peer.closed = true
    frame(8, Buffer.alloc(0))
    socket.end()
  }
  let buffer = Buffer.alloc(0)
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    for (;;) {
      if (buffer.length < 2) return
      const opcode = buffer[0] & 15
      let length = buffer[1] & 127
      let at = 2
      if (length === 126) {
        if (buffer.length < 4) return
        length = buffer.readUInt16BE(2)
        at = 4
      } else if (length === 127) {
        if (buffer.length < 10) return
        length = Number(buffer.readBigUInt64BE(2))
        at = 10
      }
      const masked = (buffer[1] & 128) !== 0
      if (buffer.length < at + (masked ? 4 : 0) + length) return
      const mask = masked ? buffer.subarray(at, at + 4) : null
      at += masked ? 4 : 0
      const payload = Buffer.from(buffer.subarray(at, at + length))
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3]
      buffer = buffer.subarray(at + length)
      if (opcode === 8) {
        peer.close()
        return
      }
      if (opcode === 1) peer.onMessage(payload.toString(), false)
      else if (opcode === 2) peer.onMessage(payload, true)
    }
  })
  socket.on('close', () => {
    peer.closed = true
    peer.onClose()
  })
  socket.on('error', () => {})
  return peer
}
