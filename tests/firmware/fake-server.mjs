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
    replies: [],             // answers to give first, one each, before `reply`
    converseDelay: 200,
    heardEnoughAt: 0,        // bytes of a recording after which the server says it has heard enough
    loses102: false,         // true: that word never arrives (something in between drops it); the answer itself comes instead
    unauthorised: [],        // paths asked for without the robot's id and secret
    proves: false,           // true: answers "are you my server?" (/api/device/hello) as the robot's own server; false: as a server from before 0.12 would
    secret: '',              // the robot's secret, for that proof (a scenario sets it)
    told: [],                // paths of the requests that carried the robot's secret
    heartbeats: [], announces: [], reports: [], done: [], events: [], fetched: [], converse: [],
    // The wake word connection (the real server's port 8097): what arrived on it, and how it behaves.
    wake: { sessions: 0, open: 0, bytes: 0, listens: 0, told: [], ready: 0, pings: 0 },
    wakeCall: 0,             // set to a new number: the server "hears the wake word" and answers
    wakeWord: {},            // more to say with "I was called" ({ word: true }: by the wake word, not a button)
    wakeHolds: false,        // true: after a "listen" it goes on listening, and answers nothing
    wakeAgain: false,        // true: once it has spoken, it is told that the conversation goes on (this once)
    wakeDead: false,         // true: it stops reading and says nothing more, without hanging up (a dead connection)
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

  function handle(sock, method, path, headers, body, pieces = false) {
    if (path === '/_ctl') {
      const c = body.length ? JSON.parse(body.toString()) : {}
      if (c.audio_seconds) { s.audio = Buffer.alloc(32000 * c.audio_seconds); delete c.audio_seconds }
      if (c.command) { const cmd = { id: s.nextId++, ...c.command }; s.queue.push(cmd); delete c.command; Object.assign(s, c); return send(sock, 200, { id: cmd.id }) }
      if (c.clear) { for (const k of ['heartbeats', 'announces', 'reports', 'done', 'events', 'fetched', 'converse', 'told']) s[k] = []; delete c.clear }
      Object.assign(s, c)
      const last = s.heartbeats.at(-1)
      return send(sock, 200, { config: s.config, unauthorised: s.unauthorised, heartbeats: s.heartbeats.length, announces: s.announces.length, last: last ?? null, reports: s.reports, done: s.done, events: s.events, fetched: s.fetched, converse: s.converse, configSent: s.configSent ?? 0, told: s.told, wake: s.wake, wakePort: s.wakePort, mics: s.mics ?? [] })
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
    if ((path.startsWith('/api/device/audio/') || path.startsWith('/api/device/music/')) && s.audioStall) {
      // The Wi-Fi gives out in the middle of a sentence: the first part arrives, then nothing, and nobody hangs up.
      sock.write(`HTTP/1.1 200 X\r\ncontent-type: application/octet-stream\r\ncontent-length: ${s.audio.length}\r\nconnection: close\r\n\r\n`)
      return sock.write(s.audio.subarray(0, s.audioStall))
    }
    if (path.startsWith('/api/device/audio/') || path.startsWith('/api/device/music/')) return send(sock, 200, s.audio)
    if (path.startsWith('/api/device/picture')) {
      // A picture for the round screen: every id has its own, but the one of only noughts isn't there.
      const id = path.split('id=')[1]
      s.fetched.push(id)
      if (/^0*$/.test(id)) return send(sock, 404, { statusMessage: 'no such picture' })
      const dots = Buffer.from(Array.from({ length: 240 * 240 * 2 }, (_, i) => (i * 31 + id.charCodeAt(i % id.length)) & 255))
      return s.pictureCut ? send(sock, 200, dots.subarray(0, s.pictureCut), { 'content-length': dots.length }) : send(sock, 200, dots)
    }
    if (path === '/api/device/speedtest') {
      // The speed test as the real server tells it: one line at a time down a connection that stays open.
      const lines = s.speedLines ?? ['wait', 'find', 'ping -1', 'ping 12', 'down 12.5 20', 'down 180.2 60', 'down 245.3 100', 'up 20.1 30', 'up 38.1 100', 'done 245.3 38.1 12']
      sock.write('HTTP/1.1 200 X\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\n')
      let i = 0
      const next = () => {
        if (sock.destroyed) return
        if (i >= lines.length) return sock.end()
        sock.write(lines[i++] + '\n')
        setTimeout(next, s.speedEvery ?? 250)
      }
      return next()
    }
    if (path === '/api/device/converse') {
      // Where the sound stops and the silence the robot fills the rest with begins.
      let sound = body.length
      while (sound >= 2 && body.readInt16LE(sound - 2) === 0) sound -= 2
      s.converse.push({ asked: headers['x-asked'] ?? null, cut: headers['x-cut'] ?? null, early: headers['x-early-stop'] ?? null, tones: headers['x-tones'] ?? null, pieces, sound, bytes: body.length, peak: body.length >= 2 ? Math.max(...Array.from({ length: Math.min(2000, body.length >> 1) }, (_, i) => Math.abs(body.readInt16LE(i * 2)))) : 0 })
      const reply = s.replies.shift() ?? s.reply
      return setTimeout(() => send(sock, 200, reply), s.converseDelay)
    }
    if (path === '/api/device/mic') {
      s.mics = [...(s.mics ?? []), { shift: headers['x-mic-shift'] ?? null, bytes: body.length, peak: Math.max(...Array.from({ length: body.length >> 1 }, (_, i) => Math.abs(body.readInt16LE(i * 2)))) }]
      return send(sock, 200, { ok: true })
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
        head = { method, path, headers, length: Number(headers['content-length'] ?? 0), pieces: /chunked/i.test(headers['transfer-encoding'] ?? '') ? [] : null, got: 0 }
        buf = buf.subarray(end + 4)
      }
      // A body sent in pieces (a recording that ends when the robot says so): each is its length
      // in hex, a line end, the bytes, a line end; a piece of no length is the end.
      if (head.pieces) {
        while (!head.whole) {
          const line = buf.indexOf('\r\n')
          if (line < 0) break
          const size = parseInt(buf.subarray(0, line).toString(), 16)
          if (buf.length < line + 2 + size + 2) break
          if (size === 0) head.whole = true
          else { head.pieces.push(buf.subarray(line + 2, line + 2 + size)); head.got += size }
          buf = buf.subarray(line + 2 + size + 2)
        }
        if (s.heardEnoughAt && !head.told && !head.whole && head.got >= s.heardEnoughAt) {
          head.told = true
          // A server whose "102" gets lost on the way says nothing here: its answer is the sign.
          if (!s.loses102) sock.write('HTTP/1.1 102 Processing\r\n\r\n')
          else setTimeout(() => !head.whole && send(sock, 200, s.replies.shift() ?? s.reply), 300)
        }
        if (head.whole) {
          const h = head
          head = { length: Infinity }
          if (h.told && s.loses102) return s.converse.push({ early: h.headers['x-early-stop'] ?? null, tones: h.headers['x-tones'] ?? null, sound: h.got, bytes: h.got, pieces: true })
          try { handle(sock, h.method, h.path, h.headers, Buffer.concat(h.pieces), true) } catch (error) { console.error('[fake server]', error); sock.destroy() }
        }
        return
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

  // The wake word listener: a robot says who it is, then sends its microphone as it goes
  // ('A' + length + samples) with a word now and then ('J' + length + JSON); the server answers in lines of JSON.
  const wake = net.createServer((sock) => {
    sockets.add(sock)
    s.wake.sessions++
    s.wake.open++
    sock.on('close', () => { sockets.delete(sock); s.wake.open-- })
    sock.on('error', () => {})
    let buf = Buffer.alloc(0)
    let greeted = false
    let called = s.wakeCall
    const say = (o) => { if (!sock.destroyed && !s.wakeDead) sock.write(JSON.stringify(o) + '\n') }
    const answer = () => {
      say({ event: 'wake', ...s.wakeWord })
      setTimeout(() => say({ event: 'got' }), 400)
      setTimeout(() => say({ event: 'thinking' }), 600)
      setTimeout(() => say({ event: 'reply', ...s.reply }), 900)
    }
    const timer = setInterval(() => {
      if (s.wakeDead) sock.pause()
      else if (sock.isPaused()) sock.resume()
      if (s.wakeCall !== called) { called = s.wakeCall; answer() }
    }, 50)
    sock.on('close', () => clearInterval(timer))
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk])
      if (!greeted) {
        const end = buf.indexOf('\n')
        if (end < 0) return
        greeted = true
        buf = buf.subarray(end + 1)
        say({ ok: true, chime: false })
      }
      while (buf.length >= 3) {
        const n = buf[1] | (buf[2] << 8)
        if (buf.length < 3 + n) break
        if (buf[0] === 0x41) s.wake.bytes += n
        else {
          const word = JSON.parse(buf.subarray(3, 3 + n).toString())
          if (word.type === 'listen') { s.wake.listens++; if (s.wakeHolds) say({ event: 'wake' }); else answer() }
          if (word.type === 'listen' || word.type === 'talk' || word.type === 'enough') s.wake.told.push(word.talk ? 'listen+talk' : word.type)
          if (word.type === 'enough') say({ event: 'idle' })
          if (word.type === 'ready' && s.wakeAgain) { s.wakeAgain = false; say({ event: 'again', talk: true }) }
          if (word.type === 'ready') s.wake.ready++
          if (word.type === 'ping') s.wake.pings++
        }
        buf = buf.subarray(3 + n)
      }
    })
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => wake.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      s.wakePort = wake.address().port
      resolve({
        port, state: s, url: `http://127.0.0.1:${port}`,
        /** Gone from the network: nothing listens, connections are refused. */
        stop: () => new Promise((r) => { for (const k of sockets) k.destroy(); wake.close(); server.close(() => r()) }),
      })
    }))
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const f = await startFakeServer()
  console.log(f.url)
}
