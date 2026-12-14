#!/usr/bin/env node
// A pretend pico-bot that speaks the same HTTP protocol as the real firmware: it says hello, shows
// (prints) its pairing code, checks in every couple of seconds, carries out commands and reports
// back. For trying the portal before the hardware is built. No dependencies: plain Node 22.
//
//   node scripts/sim-robot.mjs [server-url] [--name "Desk Pal"] [--id pb-sim1]
//
// Its identity is kept in ~/.pico-bot-sim-<id>.json, so it stays paired between runs.
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
const server = (args.find((a) => /^https?:\/\//.test(a)) || process.env.PICO_BOT_URL || `http://127.0.0.1:${process.env.PORT || 8095}`).replace(/\/$/, '')
const id = flag('id', 'pb-sim0001')
const name = flag('name', 'Simulated Pico')
const file = join(homedir(), `.pico-bot-sim-${id}.json`)

let me
try {
  me = JSON.parse(readFileSync(file, 'utf8'))
} catch {
  me = { id, secret: randomBytes(24).toString('hex') }
  writeFileSync(file, JSON.stringify(me))
}

const state = { expression: 'neutral', chest: 'heartbeat', mode: 'idle', rssi: -52, uptime: 0, freeMemory: 142000, ip: '10.0.0.99', firmware: 'sim' }
const done = []
const events = []
let configVersion = null
const started = Date.now()
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a)

async function post(path, body) {
  const res = await fetch(`${server}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-robot-id': me.id, authorization: `Bearer ${me.secret}` },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) {
    const err = new Error(`${res.status} ${text.slice(0, 160)}`)
    err.status = res.status
    throw err
  }
  return text ? JSON.parse(text) : {}
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function pair() {
  let shown
  for (;;) {
    try {
      const a = await post('/api/device/announce', { id: me.id, secret: me.secret, name, board: 'simulator', firmware: 'sim', ip: state.ip, capabilities: { matrix: 'max7219', audio: false, servos: true, touch: 'pad' } })
      if (a.status === 'paired') return log(`Paired as "${a.name}".`)
      if (a.code !== shown) {
        shown = a.code
        log(`Waiting to be paired. The code on my face is: ${a.code}  (type it in under "Add a robot")`)
      }
    } catch (e) {
      log(`Can't reach ${server}: ${e.message}`)
    }
    await sleep(3000)
  }
}

function run(cmd) {
  switch (cmd.type) {
    case 'expression':
      state.expression = cmd.name
      if (cmd.seconds) setTimeout(() => (state.expression = 'neutral'), cmd.seconds * 1000)
      break
    case 'chest':
      state.chest = cmd.name
      if (cmd.seconds) setTimeout(() => (state.chest = 'heartbeat'), cmd.seconds * 1000)
      break
    case 'thinking':
      state.mode = cmd.on ? 'thinking' : 'idle'
      state.expression = cmd.on ? 'neural' : 'neutral'
      break
    case 'say':
      state.mode = 'speaking'
      state.chest = 'speaking'
      setTimeout(() => Object.assign(state, { mode: 'idle', chest: 'heartbeat' }), 3000)
      log(`🔊 "${cmd.text}"${cmd.audio ? ` (voice clip ${Math.round(cmd.audio.bytes / 1024)} KB)` : ' (no voice: speech service offline)'}`)
      break
    case 'clock':
      Object.assign(state, cmd.on ? { mode: 'clock', expression: 'clock' } : { mode: 'idle', expression: 'neutral' })
      if (cmd.on && cmd.seconds) setTimeout(() => Object.assign(state, { mode: 'idle', expression: 'neutral' }), cmd.seconds * 1000)
      break
    case 'listen':
      done.push({ id: cmd.id, ok: false, error: 'the simulator has no microphone' })
      return
    case 'reboot':
      log('Restarting (pretend).')
      break
  }
  log(`✓ ${cmd.type} ${JSON.stringify({ ...cmd, id: undefined, type: undefined, audio: undefined })}`)
  done.push({ id: cmd.id, ok: true })
}

async function main() {
  log(`Simulated robot ${me.id} talking to ${server}`)
  await pair()
  for (;;) {
    state.uptime = Math.round((Date.now() - started) / 1000)
    try {
      const sent = done.splice(0)
      const a = await post('/api/device/heartbeat', { state, configVersion, done: sent, events: events.splice(0) })
      if (a.config) {
        configVersion = a.config.version
        state.expression = a.config.face.idleExpression
        state.chest = a.config.chest.idleAnimation
        log(`Settings received (eyes ${a.config.face.eyeColor}, chest ${a.config.chest.idleAnimation}).`)
      }
      for (const c of a.commands ?? []) run(c)
    } catch (e) {
      if (e.status === 401) {
        log('The server forgot me: pairing again.')
        me.secret = randomBytes(24).toString('hex')
        writeFileSync(file, JSON.stringify(me))
        await pair()
      } else log(`Heartbeat failed: ${e.message}`)
    }
    // Now and then, someone pats its head.
    if (Math.random() < 0.01) events.push({ type: 'touch' })
    await sleep(2000)
  }
}
main()
