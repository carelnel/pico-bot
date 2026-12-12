#!/usr/bin/env node
// Pretends to be a robot's microphone on the wake word connection: streams a WAV file (16 kHz,
// 16-bit mono) to the server in real time and prints what the server sends back. For trying the
// wake word without the hardware. Pair the simulated robot first (scripts/sim-robot.mjs), since this
// uses its identity.
//
//   node scripts/wake-test.mjs recording.wav [--host 127.0.0.1] [--port 8097] [--id pb-sim0001]
//
// Make a test file with:  arecord -r 16000 -f S16_LE -c 1 -d 5 recording.wav
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
const file = args.find((a) => a.endsWith('.wav'))
if (!file) {
  console.error('Usage: node scripts/wake-test.mjs recording.wav [--host 127.0.0.1] [--port 8097] [--id pb-sim0001]')
  process.exit(1)
}
const id = flag('id', 'pb-sim0001')
const me = JSON.parse(readFileSync(join(homedir(), `.pico-bot-sim-${id}.json`), 'utf8'))

function pcmOf(wav) {
  let offset = 12
  let rate = 16000
  while (offset + 8 <= wav.length) {
    const chunk = wav.toString('ascii', offset, offset + 4)
    const size = wav.readUInt32LE(offset + 4)
    if (chunk === 'fmt ') rate = wav.readUInt32LE(offset + 12)
    if (chunk === 'data') return { pcm: wav.subarray(offset + 8, offset + 8 + size), rate }
    offset += 8 + size + (size % 2)
  }
  throw new Error('Not a WAV file')
}
const { pcm, rate } = pcmOf(readFileSync(file))
if (rate !== 16000) console.warn(`The file is ${rate} Hz; robots send 16000 Hz, so detection may suffer.`)
// A second of quiet either side, like a real room.
const silence = Buffer.alloc(32000)
const audio = Buffer.concat([silence, pcm, silence, silence, silence])

const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a)
const socket = connect({ host: flag('host', '127.0.0.1'), port: Number(flag('port', 8097)) })
let buffer = ''
let streaming = true
const frame = (kind, body) => {
  const head = Buffer.alloc(3)
  head[0] = kind.charCodeAt(0)
  head.writeUInt16LE(body.length, 1)
  socket.write(Buffer.concat([head, body]))
}
socket.on('connect', () => socket.write(`${JSON.stringify({ id: me.id, secret: me.secret, rate: 16000 })}\n`))
socket.on('data', (chunk) => {
  buffer += chunk.toString('utf8')
  let nl
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const event = JSON.parse(buffer.slice(0, nl))
    buffer = buffer.slice(nl + 1)
    log('<-', event.event, event.say ?? event.heard ?? event.message ?? '')
    if (event.event === 'hello' && event.ok) stream()
    if (event.event === 'reply') {
      setTimeout(() => {
        frame('J', Buffer.from(JSON.stringify({ type: 'ready' })))
        log('-> ready')
        setTimeout(() => socket.end(), 6000)
      }, 500)
    }
  }
})
socket.on('close', () => {
  streaming = false
  log('closed')
})

async function stream() {
  log(`streaming ${(pcm.length / 32000).toFixed(1)} s of sound`)
  for (let i = 0; i < audio.length && streaming; i += 2048) {
    frame('A', audio.subarray(i, i + 2048))
    await new Promise((r) => setTimeout(r, 64))
  }
  log('done streaming')
}
