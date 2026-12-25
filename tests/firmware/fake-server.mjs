// A pretend Pico-Bot server for the firmware test bench: it speaks just enough of /api/device/* for
// a robot to pair, check in, fetch sound and update itself, and it can be told to misbehave the way
// real networks do (go away, hang, answer in dribs and drabs, cut a download short).
// A scenario steers it over POST /_ctl; everything a robot sent is kept for the test to look at.
import { createHash, createHmac } from 'node:crypto'
import net from 'node:net'

export function startFakeServer() {
  const s = {
    mode: 'ok',              // ok | hang (accepts, never answers) | refuse (hangs up at once) | error (500s)
    dribble: 0,              // > 0: answers go out this many bytes at a time, 15 ms apart
    paired: true,
    code: '4821',
    unknown: false,          // true: 401 to heartbeats (the server forgot this robot)
    pollMs: 150,
    config: { version: 1, face: {}, chest: {}, voice: { volume: 70 }, motion: {}, wake: {} },
    queue: [],               // commands waiting for the next heartbeat
    nextId: 1,
    files: {},               // firmware files by name
    cut: {},                 // {name: bytes}: that download stops early
    corrupt: {},             // {name: true}: bytes changed on the way (same length)
    noHash: false,
    audio: Buffer.alloc(16000),   // half a second of quiet
    reply: { say: 'Hello there', expression: 'happy', audio: { id: 'a1' } },
    converseDelay: 200,
    heardEnoughAt: 0,        // bytes of a recording after which the server says it has heard enough
    unauthorised: [],        // paths asked for without the robot's id and secret
    proves: false,           // true: answers "are you my server?" (/api/device/hello) as the robot's own server; false: as a server from before 0.12 would
    secret: '',              // the robot's secret, for that proof (a scenario sets it)
    told: [],                // paths of the requests that carried the robot's secret
    heartbeats: [], announces: [], reports: [], done: [], events: [], fetched: [], converse: [],
  }
  const sockets = new Set()

  function send(sock, status, body, headers = {}) {
    const data = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
    const len = headers['content-length'] ?? data.length
    delete headers['content-length']
    const head = `HTTP/1.1 ${status} X\r\ncontent-type: application/json\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}content-length: ${len}\r\nconnection: close\r\n\r\n`
    if (!s.dribble) return sock.end(Buffer.concat([Buffer.from(head), data]))
    sock.write(head)
    let at = 0
    const step = () => {
      if (sock.destroyed) return
      if (at >= data.length) return sock.end()
      sock.write(data.subarray(at, at + s.dribble))
      at += s.dribble
      setTimeout(step, 15)
    }
    step()
  }

  function handle(sock, method, path, headers, body) {
    if (path === '/_ctl') {
      const c = body.length ? JSON.parse(body.toString()) : {}
      if (c.audio_seconds) { s.audio = Buffer.alloc(32000 * c.audio_seconds); delete c.audio_seconds }
      if (c.command) { const cmd = { id: s.nextId++, ...c.command }; s.queue.push(cmd); delete c.command; Object.assign(s, c); return send(sock, 200, { id: cmd.id }) }
      if (c.clear) { for (const k of ['heartbeats', 'announces', 'reports', 'done', 'events', 'fetched', 'converse', 'told']) s[k] = []; delete c.clear }
      Object.assign(s, c)
      const last = s.heartbeats.at(-1)
      return send(sock, 200, { config: s.config, unauthorised: s.unauthorised, heartbeats: s.heartbeats.length, announces: s.announces.length, last: last ?? null, reports: s.reports, done: s.done, events: s.events, fetched: s.fetched, converse: s.converse, configSent: s.configSent ?? 0, told: s.told })
    }
    if (s.mode === 'hang') return
    if (s.mode === 'refuse') return sock.destroy()
    if (s.mode === 'error') return send(sock, 500, { statusMessage: 'the server is having a bad day' })
    if (headers.authorization || (s.secret && body.includes(s.secret))) s.told.push(path)
    if (path === '/api/device/hello' && s.proves) {
      const { nonce } = JSON.parse(body.toString())
      return send(sock, 200, { proof: createHmac('sha256', createHash('sha256').update(s.secret).digest('hex')).update(nonce).digest('hex') })
    }
    // Everything under /api/device/ but the first hello needs the robot's id and secret, as on the real server.
    if (path !== '/api/device/announce' && !(headers['x-robot-id'] && /^Bearer \w{16,}$/.test(headers.authorization ?? ''))) {
      s.unauthorised.push(path)
      return send(sock, 403, { statusMessage: 'who are you?' })
    }
    const json = () => (body.length ? JSON.parse(body.toString()) : {})
    if (path === '/api/device/announce') {
      s.announces.push(json())
      return send(sock, 200, s.paired ? { status: 'paired' } : { status: 'pending', code: s.code })
    }
    if (path === '/api/device/heartbeat') {
      if (s.unknown) return send(sock, 401, { statusMessage: 'unknown robot' })
      const b = json()
      s.heartbeats.push(b.state ?? {})
      s.done.push(...(b.done ?? []))
      s.events.push(...(b.events ?? []))
      const d = new Date()
      const answer = { commands: s.queue.splice(0), pollMs: s.pollMs, time: [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), (d.getDay() + 6) % 7], utcOffset: 120, weather: null }
      if (b.configVersion !== s.config.version) { answer.config = s.config; s.configSent = (s.configSent ?? 0) + 1 }
      return send(sock, 200, answer)
    }
    if (path === '/api/device/report') { s.reports.push(json()); return send(sock, 200, { ok: true }) }
    if (path.startsWith('/api/device/firmware/')) {
      const name = path.split('/').pop()
      s.fetched.push(name)
      if (!(name in s.files)) return send(sock, 404, { statusMessage: 'no such file' })
      let data = Buffer.from(s.files[name])
      const headers = s.noHash ? {} : { 'x-sha256': createHash('sha256').update(data).digest('hex') }
      if (s.corrupt[name]) { data = Buffer.from(data); data[data.length >> 1] ^= 0x20 }
      if (name in s.cut) { headers['content-length'] = data.length; data = data.subarray(0, s.cut[name]) }
      return send(sock, 200, data, headers)
    }
    if (path.startsWith('/api/device/audio/') || path.startsWith('/api/device/music/')) return send(sock, 200, s.audio)
    if (path === '/api/device/converse') {
      // Where the sound stops and the silence the robot fills the rest with begins.
      let sound = body.length
      while (sound >= 2 && body.readInt16LE(sound - 2) === 0) sound -= 2
      s.converse.push({ cut: headers['x-cut'] ?? null, early: headers['x-early-stop'] ?? null, sound, bytes: body.length, peak: body.length >= 2 ? Math.max(...Array.from({ length: Math.min(2000, body.length >> 1) }, (_, i) => Math.abs(body.readInt16LE(i * 2)))) : 0 })
      return setTimeout(() => send(sock, 200, s.reply), s.converseDelay)
    }
    send(sock, 404, { statusMessage: 'not found' })
  }

  const server = net.createServer((sock) => {
    sockets.add(sock)
    sock.on('close', () => sockets.delete(sock))
    sock.on('error', () => {})
    let buf = Buffer.alloc(0)
    let head = null
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk])
      if (!head) {
        const end = buf.indexOf('\r\n\r\n')
        if (end < 0) return
        const lines = buf.subarray(0, end).toString().split('\r\n')
        const [method, path] = lines[0].split(' ')
        const headers = Object.fromEntries(lines.slice(1).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()] }))
        head = { method, path, headers, length: Number(headers['content-length'] ?? 0) }
        buf = buf.subarray(end + 4)
      }
      // "I have heard enough": an interim answer in the middle of a recording, for a robot that asked.
      if (head.path === '/api/device/converse' && s.heardEnoughAt && !head.told && head.headers?.['x-early-stop'] && buf.length >= s.heardEnoughAt && buf.length < head.length) {
        head.told = true
        sock.write('HTTP/1.1 102 Processing\r\n\r\n')
      }
      if (buf.length >= head.length) {
        const h = head
        head = { length: Infinity }
        try { handle(sock, h.method, h.path, h.headers, buf.subarray(0, h.length)) } catch (error) { console.error('[fake server]', error); sock.destroy() }
      }
    })
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      resolve({
        port, state: s, url: `http://127.0.0.1:${port}`,
        /** Gone from the network: nothing listens, connections are refused. */
        stop: () => new Promise((r) => { for (const k of sockets) k.destroy(); server.close(() => r()) }),
      })
    })
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const f = await startFakeServer()
  console.log(f.url)
}
