// A stand-in for Spotify Soloist, for tests: the same options, files, messages and sound card, and a
// steady tone for a song. Written from Spotify's documentation; starting up and the files were compared
// with the real one (2.1.1), playing was not.
// The "phone" in these tests is a message of its own on the same socket: { type: 'phone', do: … }.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { acceptWebSocket } from '../../scripts/ws-standin.mjs'

const args = process.argv.slice(2)
const option = (name) => args[args.indexOf(name) + 1]
if (args[0] === '--version') {
  console.log(`soloist 9.9.9.1 build ${Math.floor(Date.now() / 1000)} (20261226) (gabc) (linux/x86_64)`)
  process.exit(0)
}
const data = option('--data-dir')
if (args[0] === 'setup-api-key') {
  const key = readFileSync(0, 'utf8').trim()
  if (key.startsWith('wrong')) process.exit(1)
  writeFileSync(join(data, 'api-key'), key)
  process.exit(0)
}
if (!existsSync(join(data, 'api-key'))) {
  console.error('No API key')
  process.exit(1)
}

const songs = [{ name: 'Sultans of Swing', by: 'Dire Straits', hz: 440 }, { name: 'Money for Nothing', by: 'Dire Straits', hz: 1000 }]
let at = 0
let position = 0
let began = 0
let status = 'idle'
let active = false
let loggedIn = existsSync(join(data, 'session'))
let volume = Number(option('--initial-volume'))
let sound = null
const peers = new Set()
const say = (m, to = peers) => {
  for (const p of to) p.send(JSON.stringify(m))
}
const item = () => ({ uri: `spotify:track:${at}abc`, entity_type: 'track', decorations: { identity: { name: songs[at].name }, creators: [{ uri: 'spotify:artist:1', entity_type: 'artist', decorations: { identity: { name: songs[at].by } } }], playback: { duration_ms: 240000 } } })
const where = () => position + (status === 'playing' ? Date.now() - began : 0)
const auth = () => ({ type: 'auth_state', logged_in: loggedIn, is_active: active, device_name: option('--device-name') })
const snapshot = () => ({ type: 'playback_state', status, item: item(), position: { position_ms: where(), timestamp_ms: Date.now(), speed: status === 'playing' ? 1 : 0 }, volume, is_active: active })

function setStatus(to) {
  position = where()
  began = Date.now()
  status = to
  sound?.kill('SIGKILL')
  sound = null
  if (to === 'playing') {
    const player = spawn('pacat', ['--playback', '--raw', '--format=s16le', '--rate=44100', '--channels=2', '--latency-msec=200'], { stdio: ['pipe', 'ignore', 'inherit'] })
    sound = player
    player.stdin.on('error', () => {})
    const { hz } = songs[at]
    let n = 0
    const more = () => {
      while (sound === player) {
        const b = Buffer.alloc(4410 * 4)
        for (let i = 0; i < 4410; i++, n++) {
          const v = Math.round(Math.sin((2 * Math.PI * hz * n) / 44100) * 12000)
          b.writeInt16LE(v, i * 4)
          b.writeInt16LE(v, i * 4 + 2)
        }
        if (!player.stdin.write(b)) return void player.stdin.once('drain', more)
      }
    }
    more()
  }
  say(snapshot())
}
function skip(to) {
  at = (to + songs.length) % songs.length
  position = 0
  began = Date.now()
  say({ type: 'track_changed', item: item() })
  setStatus('buffering')
  setTimeout(() => setStatus('playing'), 200)
}

const server = createServer()
server.on('upgrade', (req, socket) => {
  const peer = acceptWebSocket(req, socket)
  peers.add(peer)
  peer.onClose = () => peers.delete(peer)
  say(auth(), [peer])
  if (loggedIn) say(snapshot(), [peer])
  peer.onMessage = (text) => {
    const m = JSON.parse(text)
    if (m.type === 'phone') {
      if (m.do === 'pick' && readFileSync(join(data, 'api-key'), 'utf8').startsWith('refused')) {
        console.error('login failed: make sure the API key is valid')
        say(auth())
      } else if (m.do === 'pick') {
        loggedIn = active = true
        writeFileSync(join(data, 'session'), '')
        say(auth())
      } else if (m.do === 'away') {
        active = false
        setStatus('paused')
        say({ type: 'device_changed', is_active: false, device_name: 'Phone' })
      } else if (m.do === 'expire') process.exit(10)
      return
    }
    if (!loggedIn) return say({ type: 'error', message: 'command requires authentication' }, [peer])
    if (m.command === 'play') setStatus('playing')
    else if (m.command === 'pause') setStatus('paused')
    else if (m.command === 'skip_next') skip(at + 1)
    else if (m.command === 'skip_prev') skip(at - 1)
    else if (m.command === 'set_volume') say({ type: 'volume_changed', volume: (volume = m.volume) })
    else if (m.command === 'get_state') return say(snapshot(), [peer])
    say({ type: 'command_result', command: m.command }, [peer])
  }
})
server.listen(0, '127.0.0.1', () => {
  writeFileSync(join(data, 'ws.addr'), '127.0.0.1')
  writeFileSync(join(data, 'ws.port'), String(server.address().port))
})
process.on('SIGTERM', () => {
  sound?.kill('SIGKILL')
  for (const f of ['ws.addr', 'ws.port']) rmSync(join(data, f), { force: true })
  process.exit(0)
})
