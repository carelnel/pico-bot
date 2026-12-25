// How long a real conversation takes, with real speech: a built portal server, the real speech
// service (Whisper and Piper), a stand-in AI (scripts/fake-ai.mjs), and a pretend robot that sends a
// recording at the speed a microphone makes it, the way the firmware does.
//
//   pnpm build
//   SPEECH_URL=http://127.0.0.1:8096 node scripts/speech-check.mjs question.wav another.wav
//
// Each recording is a 16 kHz, 16-bit, mono WAV of somebody asking something. Add ":2.4" after a
// file's name to say that the speaking ends 2.4 seconds in; the times are then counted from there.
//
//   RECORD_SECONDS=5   how long the robot records (the Voice page's setting)
//   EARLY=0            behave like firmware that can't be told to stop early (0.12 and older)
//   SERVER_DIR=path    another build of the server (a folder holding .output), to compare
//   THINK_MS=350       how long the stand-in AI takes before its first word
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeAi } from './fake-ai.mjs'
import { root, sleep, startPortal } from './robot-check.mjs'

const RATE = 16000
const CHUNK = 2048 // bytes: 64 ms, what the firmware sends at a time

function wavPcm(file) {
  const wav = readFileSync(file)
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.readUInt32LE(24) !== RATE || wav.readUInt16LE(22) !== 1 || wav.readUInt16LE(34) !== 16) throw new Error(`${file} has to be a 16 kHz, 16-bit, mono WAV.`)
  let offset = 12
  while (offset + 8 <= wav.length) {
    const size = wav.readUInt32LE(offset + 4)
    if (wav.toString('ascii', offset, offset + 4) === 'data') return wav.subarray(offset + 8, offset + 8 + size)
    offset += 8 + size + (size % 2)
  }
  throw new Error(`${file} has no sound in it.`)
}

/**
 * Records `pcm` "live" into POST /api/device/converse: one chunk every 64 ms. When the server says
 * it has heard enough (an interim 102), the rest goes out as silence at once, as the firmware does.
 */
function converse(port, headers, pcm, early) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1')
    const started = Date.now()
    const got = []
    let sent = 0
    let stoppedAt = null
    let timer
    const finish = () => {
      clearInterval(timer)
      if (sent < pcm.length) socket.write(Buffer.alloc(pcm.length - sent))
      sent = pcm.length
    }
    socket.on('connect', () => {
      socket.write(`POST /api/device/converse HTTP/1.0\r\nHost: 127.0.0.1:${port}\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}Content-Length: ${pcm.length}\r\nConnection: close\r\n\r\n`)
      timer = setInterval(() => {
        // Keeps to the clock even when a timer fires late.
        const due = Math.min(pcm.length, Math.floor((Date.now() - started) / 64) * CHUNK)
        if (due > sent) socket.write(pcm.subarray(sent, due))
        sent = Math.max(sent, due)
        if (sent >= pcm.length) clearInterval(timer)
      }, 16)
    })
    socket.on('data', (c) => {
      got.push(c)
      if (early && stoppedAt === null && sent < pcm.length) {
        stoppedAt = Date.now() - started
        finish()
      }
    })
    socket.on('error', reject)
    socket.on('close', () => {
      clearInterval(timer)
      let all = Buffer.concat(got).toString()
      while (/^HTTP\/1\.\d 10\d/.test(all)) all = all.slice(all.indexOf('\r\n\r\n') + 4)
      const split = all.indexOf('\r\n\r\n')
      const status = Number(all.split(' ')[1])
      let reply = {}
      try { reply = JSON.parse(all.slice(split + 4)) } catch { /* not an answer */ }
      resolve({ status, reply, stoppedMs: stoppedAt, replyMs: Date.now() - started })
    })
  })
}

/** Fetches the answer's sound the way the firmware does; resolves with when its first sample arrived. */
function firstSound(port, headers, id) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1')
    const started = Date.now()
    let head = Buffer.alloc(0)
    let first = null
    let bytes = 0
    socket.on('connect', () => socket.write(`GET /api/device/audio/${id} HTTP/1.0\r\nHost: 127.0.0.1:${port}\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}X-Stream: 1\r\nConnection: close\r\n\r\n`))
    socket.on('data', (c) => {
      if (first === null) {
        head = Buffer.concat([head, c])
        const at = head.indexOf('\r\n\r\n')
        if (at >= 0 && head.length > at + 4) {
          first = Date.now() - started
          bytes = head.length - at - 4
        }
      } else bytes += c.length
    })
    socket.on('error', reject)
    socket.on('close', () => resolve({ firstMs: first, bytes, totalMs: Date.now() - started }))
  })
}

async function main() {
  const files = process.argv.slice(2)
  const speechUrl = process.env.SPEECH_URL?.replace(/\/$/, '')
  if (!files.length || !speechUrl) {
    console.log('Usage: SPEECH_URL=http://127.0.0.1:8096 node scripts/speech-check.mjs question.wav[:seconds-of-speech] ...')
    process.exit(2)
  }
  const early = process.env.EARLY !== '0'
  const seconds = Number(process.env.RECORD_SECONDS) || 5
  const dataDir = mkdtempSync(join(tmpdir(), 'pico-speech-'))
  const ai = await startFakeAi(0, { thinkMs: Number(process.env.THINK_MS ?? 350) })
  const port = 18600 + Math.floor(Math.random() * 300)
  const portal = await startPortal({ serverDir: process.env.SERVER_DIR || root, dataDir, port, aiPort: ai.port, speechPort: new URL(speechUrl).port })
  const rows = []
  try {
    const me = { id: 'speech-check-robot', secret: 'a-long-secret-for-the-check' }
    const headers = { 'X-Robot-Id': me.id, Authorization: `Bearer ${me.secret}` }
    const hello = await portal.api('POST', '/api/device/announce', { id: me.id, secret: me.secret, name: 'Pico', board: 'simulator', firmware: '0.12.0', ip: '127.0.0.1', capabilities: { matrix: 'max7219', audio: true, servos: true } }, headers)
    await portal.api('POST', `/api/discovery/${me.id}`, { code: hello.code, name: 'Pico' })
    await portal.api('PUT', '/api/settings/weather', { enabled: false }).catch(() => {})
    if (process.env.STT_MODEL) await portal.api('PUT', '/api/settings/voice', { sttModel: process.env.STT_MODEL })
    if (process.env.TTS_VOICE) await portal.api('PUT', '/api/settings/voice', { ttsVoice: process.env.TTS_VOICE })
    // Both models loaded before the clock starts, as on a server that has been talked to before.
    await fetch(`${speechUrl}/stt/preload?model=${process.env.STT_MODEL || 'base'}`, { method: 'POST' }).catch(() => {})
    await fetch(`${speechUrl}/tts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Ready.', voice: process.env.TTS_VOICE || 'en_US-lessac-medium', sample_rate: 16000 }) }).catch(() => {})

    for (const arg of files) {
      const [file, endsAt] = arg.split(/:(?=[\d.]+$)/)
      const clip = wavPcm(file)
      const pcm = Buffer.alloc(seconds * RATE * 2)
      clip.copy(pcm, 0, 0, Math.min(clip.length, pcm.length))
      const spoken = Math.min(seconds, endsAt ? Number(endsAt) : clip.length / (RATE * 2))
      const began = Date.now()
      const answer = await converse(port, { ...headers, 'Content-Type': 'application/octet-stream', 'X-Sample-Rate': RATE, 'X-Play-Rate': RATE, ...(early ? { 'X-Early-Stop': 1 } : {}) }, pcm, early)
      if (answer.status !== 200) throw new Error(`The server answered ${answer.status} for ${file}.\n${portal.log.slice(-800)}`)
      const sound = answer.reply.audio?.id ? await firstSound(port, headers, answer.reply.audio.id) : null
      const firstSoundS = sound?.firstMs != null ? (Date.now() - began - sound.totalMs + sound.firstMs) / 1000 : null
      rows.push({
        file: file.split('/').pop(),
        heard: answer.reply.heard ?? '',
        says: String(answer.reply.say ?? '').slice(0, 60),
        'speech ends (s)': +spoken.toFixed(2),
        'recording stops (s)': +((answer.stoppedMs ?? seconds * 1000) / 1000).toFixed(2),
        'answer known (s)': +(answer.replyMs / 1000).toFixed(2),
        'first sound (s)': firstSoundS === null ? null : +firstSoundS.toFixed(2),
        'wait after speaking (s)': firstSoundS === null ? null : +(firstSoundS - spoken).toFixed(2),
      })
      await sleep(300)
    }
  } finally {
    await portal.stop()
    await ai.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
  if (process.env.JSON_OUT) console.log(JSON.stringify(rows))
  else console.table(rows)
  const waits = rows.map((r) => r['wait after speaking (s)']).filter((w) => w !== null).sort((a, b) => a - b)
  if (waits.length) console.log(`From the end of the question to the first sound: median ${waits[Math.floor(waits.length / 2)].toFixed(2)} s over ${waits.length} recordings (${early ? 'the robot stops when told' : 'the robot records its full time'}).`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
