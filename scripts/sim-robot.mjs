#!/usr/bin/env node
// A pretend pico-bot that speaks the same HTTP protocol as the real firmware: it says hello, shows
// (prints) its pairing code, checks in every couple of seconds, carries out commands and reports
// back. For trying the portal before the hardware is built. No dependencies: plain Node 22.
//
//   node scripts/sim-robot.mjs [server-url] [--name "Desk Pal"] [--id pb-sim1] [--quick] [--firmware 0.5.2] [--presence] [--knob] [--buttons]
//
// While it runs, press Enter (or type "tap") to pat its head, "hold" for a long press and "button"
// for the talk button: that is how you stop a ringing timer or get a hello out of it.
// --firmware pretends to be an older robot, to see what the portal does for one.
// --presence fits a presence sensor: type "leave" and "arrive" to empty the room and walk back in.
// --knob fits a volume knob: "+" and "-" turn it, "mute" pushes it.
// --buttons fits the three touch buttons: "press right", "press left double", "press center hold".
//
// Like the real robot it rests when left alone: the clock or weather face after "Show it after"
// minutes, dozing off after "sleep after" minutes (Face & chest). --quick counts those in seconds.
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
const unitMs = args.includes('--quick') ? 1000 : 60_000
const firmware = flag('firmware', 'sim')

let me
try {
  me = JSON.parse(readFileSync(file, 'utf8'))
} catch {
  me = { id, secret: randomBytes(24).toString('hex') }
  writeFileSync(file, JSON.stringify(me))
}

const state = { expression: 'neutral', chest: 'heartbeat', mode: 'idle', rssi: -68, uptime: 0, freeMemory: 142000, ip: '10.0.0.99', firmware, ssid: 'HomeWiFi', networks: ['HomeWiFi'], pick: '', music: false, storageFree: 1_480_000, storageTotal: 2_097_152, memoryTotal: 8_200_000, temp: 41, resetCause: 'power', lag: 0 }
// Older firmware reports less.
if (/^0\.[0-9]\./.test(firmware)) for (const k of ['storageFree', 'storageTotal', 'memoryTotal', 'temp', 'resetCause', 'lag']) delete state[k]
const simFiles = { 'main.py': '# starts the robot\n', 'picobot.py': '# the robot\n'.repeat(900), 'config.py': "ROBOT_NAME = 'Sim'\nWIFI_PASSWORD = '(hidden)'\n", 'robot.json': '{"paired": true, "secret": "(hidden)", "networks": [{"ssid": "HomeWiFi", "password": "(hidden)"}]}', 'settings.json': '{"face": {}}', 'error.log': '' }
// The networks around the pretend robot: name, dBm, locked, access points.
const simAir = [['HomeWiFi', -47, 1, 3], ['HomeWiFi-IoT', -71, 1, 1], ['Neighbours', -66, 1, 1], ['CoffeeCorner Guest', -78, 0, 2], ['DIRECT-7F-Printer', -84, 1, 1]]
const done = []
const events = []
let configVersion = null
let config = null
let weather = null
let lastActive = Date.now()
// A presence sensor and a volume knob, when asked for.
const hasPresence = args.includes('--presence')
const hasKnob = args.includes('--knob')
const hasButtons = args.includes('--buttons')
// What its pretend program was made with; the portal can switch parts on and off.
const fitted = { matrix: 'max7219', audio: false, servos: true, touch: 'pad' }
if (hasPresence) state.present = true
let presentSince = Date.now()
let awaySleep = false
const knob = { volume: null, muted: false }
let started = Date.now()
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
let pollMs = 2000

async function pair() {
  let shown
  for (;;) {
    try {
      const a = await post('/api/device/announce', { id: me.id, secret: me.secret, name, board: 'simulator', firmware, ip: state.ip, capabilities: { ...fitted, findParts: 1, presence: hasPresence, knob: hasKnob, buttons: hasButtons ? { left: 43, center: 44, right: 0 } : false, buttonsHigh: ['right'], show: true, panels: 1 } })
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

const idleExpression = () => config?.face.idleExpression ?? 'neutral'
const idleChest = () => config?.chest.idleAnimation ?? 'heartbeat'
function wake(source) {
  const resting = state.mode === 'clock' || state.mode === 'sleeping'
  if (resting && config?.clock.wakeOn?.[source] === false) return
  lastActive = Date.now()
  if (resting) {
    Object.assign(state, { mode: 'idle', expression: idleExpression(), chest: idleChest() })
    log('Awake again.')
  }
}
// Resting, as the firmware does it: the resting face first, then dozing off.
function rest() {
  if (!config || !['idle', 'clock'].includes(state.mode)) return
  const quiet = Date.now() - lastActive
  const c = config.clock
  const sleepAfter = config.face.sleepAfterMinutes
  const pres = config.presence ?? {}
  const watching = hasPresence && pres.enabled !== false
  if (watching && !state.present && pres.awayMinutes && Date.now() - presentSince > pres.awayMinutes * unitMs) {
    Object.assign(state, { mode: 'sleeping', expression: c.enabled && c.whileAsleep === 'clock' ? 'clock' : 'sleepy', chest: 'sleeping' })
    awaySleep = true
    log('Nobody has been here for a while: dozing off.')
  } else if (sleepAfter && quiet > sleepAfter * unitMs && !(watching && state.present)) {
    awaySleep = watching
    const face = c.enabled && c.whileAsleep === 'clock' ? 'clock' : 'sleepy'
    Object.assign(state, { mode: 'sleeping', expression: face, chest: 'sleeping' })
    log(`Dozing off (${face === 'clock' ? `dimmed ${c.face} face` : 'sleepy face'}).`)
  } else if (state.mode === 'idle' && c.enabled && quiet > c.afterMinutes * unitMs) {
    Object.assign(state, { mode: 'clock', expression: 'clock' })
    log(`Resting: showing the ${c.face} face${['weather', 'skyclock'].includes(c.face) ? (weather ? ` (${weather.icon}, ${weather.temp}°${weather.unit})` : ' (no weather yet)') : ''}.`)
  }
}

// The chest as text, for "matrix" commands: each frame is 16 hex digits, one byte per row.
function drawFrame(hex) {
  const rows = []
  for (let r = 0; r < 8; r++) rows.push(parseInt(hex.slice(r * 2, r * 2 + 2), 16).toString(2).padStart(8, '0').replace(/0/g, '·').replace(/1/g, '█'))
  return rows.join('\n')
}

let rescued = false
let showTimer
let panelTimer
async function run(cmd) {
  if (rescued && cmd.type !== 'update' && cmd.type !== 'reboot') {
    done.push({ id: cmd.id, ok: false, error: 'It is in rescue mode: update it or restart it first.' })
    return
  }
  // "Ambient" commands are the robot's own fidgets: they don't count as company, so a resting robot
  // keeps resting (it only peeks out for a moment).
  const ambient = Boolean(cmd.ambient)
  const resting = state.mode === 'clock' || state.mode === 'sleeping'
  if (ambient && state.mode === 'sleeping') {
    done.push({ id: cmd.id, ok: true })
    return
  }
  if (!ambient && !['thinking', 'sleep', 'clock'].includes(cmd.type)) wake('command')
  switch (cmd.type) {
    case 'expression':
      state.expression = cmd.name
      if (cmd.seconds) setTimeout(() => (state.expression = ambient && resting && state.mode === 'clock' ? 'clock' : state.mode === 'idle' ? idleExpression() : state.expression), cmd.seconds * 1000)
      break
    case 'matrix': {
      const frames = cmd.frames.match(/.{16}/g) ?? []
      state.chest = '_matrix' // as the firmware reports it
      const ms = frames.length * cmd.ms * (cmd.loops || 1)
      setTimeout(() => (state.chest = idleChest()), cmd.seconds ? cmd.seconds * 1000 : ms)
      log(`▦ chest shows "${cmd.label ?? 'a drawing'}" (${frames.length} frames)${frames.length === 1 ? `\n${drawFrame(frames[0])}` : ''}`)
      break
    }
    case 'chest':
      state.chest = cmd.name
      if (cmd.seconds) setTimeout(() => (state.chest = idleChest()), cmd.seconds * 1000)
      break
    case 'thinking':
      state.mode = cmd.on ? 'thinking' : 'idle'
      state.expression = cmd.on ? 'neural' : 'neutral'
      break
    case 'say': {
      // Like the real robot, it does nothing else while it speaks: the sentence takes as long as its sound.
      const seconds = cmd.audio ? Math.min(20, cmd.audio.bytes / ((cmd.audio.sampleRate ?? 16000) * 2)) : Math.min(8, 0.5 + String(cmd.text).length * 0.06)
      Object.assign(state, { mode: 'speaking', chest: cmd.show || 'speaking', expression: cmd.expression ?? state.expression })
      const look = [cmd.expression, cmd.gesture && cmd.gesture !== 'none' ? `arms: ${cmd.gesture}` : '', cmd.show ? `chest: ${cmd.show}` : ''].filter(Boolean).join(', ')
      log(`🔊 "${cmd.text}"${look ? ` [${look}]` : ''}${cmd.audio ? ` (voice clip ${Math.round(cmd.audio.bytes / 1024)} KB, ${seconds.toFixed(1)} s)` : ' (no voice: speech service offline)'}`)
      await sleep(seconds * 1000)
      Object.assign(state, { mode: 'idle', chest: idleChest(), expression: idleExpression() })
      break
    }
    case 'show': {
      // The show is played by the robot itself from the score in its settings (firmware/show.py).
      const score = cmd.score ?? config?.demo?.score ?? []
      const acts = cmd.act ? score.filter((a) => a.k === cmd.act) : score
      if (!acts.length) {
        done.push({ id: cmd.id, ok: false, error: 'It has no show to play.' })
        return
      }
      clearTimeout(showTimer)
      const ms = acts.reduce((sum, a) => sum + a.s.reduce((t, step) => t + (step[0] === 'w' ? step[1] : 0), 0), 0)
      Object.assign(state, { mode: 'show', expression: 'happy' })
      showTimer = setTimeout(() => Object.assign(state, { mode: 'idle', expression: idleExpression(), chest: idleChest() }), ms)
      log(`🎬 Playing ${cmd.act ? `the "${cmd.act}" act` : 'the show'} (${Math.round(ms / 1000)} s).`)
      break
    }
    case 'show_stop':
      clearTimeout(showTimer)
      if (state.mode === 'show') Object.assign(state, { mode: 'idle', expression: idleExpression(), chest: idleChest() })
      break
    case 'sleep':
      Object.assign(state, { mode: 'sleeping', expression: config?.clock.enabled && config.clock.whileAsleep === 'clock' ? 'clock' : 'sleepy', chest: 'sleeping' })
      break
    case 'clock':
      Object.assign(state, cmd.on ? { mode: 'clock', expression: 'clock' } : { mode: 'idle', expression: 'neutral' })
      if (cmd.on && cmd.face) log(`Showing the ${cmd.face} face.`)
      if (cmd.on && cmd.seconds) setTimeout(() => Object.assign(state, { mode: 'idle', expression: 'neutral' }), cmd.seconds * 1000)
      break
    case 'listen':
      done.push({ id: cmd.id, ok: false, error: 'the simulator has no microphone' })
      return
    case 'reboot':
      log('Restarting (pretend).')
      if (rescued) Object.assign(state, { mode: 'idle', expression: 'neutral' })
      rescued = false
      break
    case 'wifi':
      if (cmd.forget) state.networks = state.networks.filter((n) => n !== cmd.forget)
      if (cmd.ssid && !state.networks.includes(cmd.ssid)) state.networks.push(cmd.ssid)
      log(`Wi-Fi networks it remembers: ${state.networks.join(', ')}`)
      break
    case 'wifi_auto':
      state.pick = ''
      break
    case 'wifi_scan': {
      // What it hears wobbles a little from one look to the next, as it does on a real radio.
      const until = Date.now() + (cmd.seconds ?? 0) * 1000
      const look = () => {
        const nets = simAir.map(([n, dbm, locked, points]) => [n, dbm + Math.round(Math.random() * 6 - 3), locked, points, state.networks.includes(n) ? 1 : 0]).sort((a, b) => b[1] - a[1])
        post('/api/device/report', { kind: 'networks', nets }).catch(() => {})
        if (Date.now() < until) setTimeout(look, 6000)
      }
      setTimeout(look, 1500)
      break
    }
    case 'wifi_join': {
      // "wrong" as the password is refused; a name that is not in the air is not in range.
      const seen = simAir.find(([n]) => n === cmd.ssid)
      await sleep(4000)
      const error = !seen ? `${cmd.ssid} is not in range.` : cmd.password?.startsWith('wrong') ? `${cmd.ssid} did not let it in: the password is probably wrong.` : null
      if (error) {
        done.push({ id: cmd.id, ok: false, error })
        return
      }
      if (!state.networks.includes(cmd.ssid)) state.networks.push(cmd.ssid)
      Object.assign(state, { ssid: cmd.ssid, pick: cmd.ssid, rssi: seen[1] })
      log(`Now on the Wi-Fi network ${cmd.ssid}.`)
      break
    }
    case 'parts':
      if (['audio', 'servos', 'matrix', 'touch'].some((k) => cmd[k] !== undefined)) {
        for (const k of ['audio', 'servos', 'matrix', 'touch']) if (cmd[k] !== undefined) fitted[k] = cmd[k]
        log(`Switched: ${JSON.stringify(fitted)}. Restarting (pretend).`)
        done.push({ id: cmd.id, ok: true })
        await pair()
        return
      }
      log(`New pins: presence ${cmd.presence_pin}, knob ${cmd.enc_clk}/${cmd.enc_dt}/${cmd.enc_sw}, buttons ${cmd.btn_left}/${cmd.btn_center}/${cmd.btn_right}. Restarting (pretend).`)
      break
    case 'find_parts': {
      log('Looking which parts are connected.')
      await sleep(2000)
      const on = (part, is, row) => (is && is !== 'none' ? [part, ...row] : [part, 'off', ''])
      await post('/api/device/report', { kind: 'parts', pins: { mic_sck: 13, mic_ws: 14, mic_sd: 16, amp_bclk: 9, amp_lrc: 4, amp_din: 5, servo_left: 7, servo_right: 8, enc_clk: 6, enc_dt: 47, enc_sw: 2 }, parts: [
        ['screen', 'found', 'The screen says it is a GC9A01.'],
        on('chest', fitted.matrix, ['ask', 'The chest lights only take signals and never send one back.']),
        on('mic', fitted.audio, ['found', 'It hears sound (loudest 12%, quietest moment 2%).']),
        on('speaker', fitted.audio, ['missing', 'It played two tones and its microphone heard the room, but not the tones. The amplifier, its power or the speaker is not connected properly.']),
        on('arms', fitted.servos, ['ask', 'Servos only take signals and never send one back.']),
        on('sensor', hasPresence, ['found', 'Its OUT wire answers. Right now it sees someone.']),
        on('knob', hasKnob, ['fault', 'Nothing answers on its DT wire.']),
        on('touch', fitted.touch, ['found', 'Its wire answers.']),
        on('buttons', hasButtons, ['found', 'Answering: left, center. Touch the right one to test it: it shares its wire with the BOOT button.']),
      ] })
      break
    }
    case 'selftest':
      log(cmd.part ? `Self-test of the ${cmd.part}.` : 'Self-test: faces, chest, beep, arms.')
      // Firmware from before the check-up sends no result.
      if (firmware === 'sim') {
        if (cmd.part === 'touch') events.push({ type: 'log', detail: 'Self-test: no touch is fitted|So says config.py, or no pins were set for it in the portal.' })
        else if (cmd.part === 'mic') events.push({ type: 'log', detail: 'Self-test: the mic has a problem|It heard nothing at all (level 0). Check SD on its data pin and that L/R goes to ground.' })
        else events.push({ type: 'log', detail: `Self-test|${cmd.part ? `${cmd.part} shown` : 'screen shown, chest shown, speaker played, mic heard level 41 of 100, arms moved'}` })
      }
      break
    case 'update': {
      // Fetch every file, as the firmware does, to prove the server serves them.
      let bytes = 0
      for (const [i, f] of cmd.files.entries()) {
        if (i % 3 === 2) await post('/api/device/report', { kind: 'progress', step: i + 1, total: cmd.files.length }).catch(() => {})
        await sleep(unitMs === 1000 ? 150 : 400)
        const r = await fetch(`${server}/api/device/firmware/${f}`, { headers: { 'x-robot-id': me.id, authorization: `Bearer ${me.secret}` } })
        if (!r.ok) {
          done.push({ id: cmd.id, ok: false, error: `${f}: HTTP ${r.status}` })
          return
        }
        bytes += (await r.arrayBuffer()).byteLength
      }
      log(`Updated to ${cmd.version}: ${cmd.files.length} files, ${Math.round(bytes / 1024)} KB.`)
      // The real one restarts here: it is gone for a moment and comes back counting from zero.
      done.push({ id: cmd.id, ok: true })
      await post('/api/device/heartbeat', { done: done.splice(0) }).catch(() => {})
      await sleep(4000)
      if (firmware !== 'sim') state.firmware = cmd.version
      // The new version reports more about itself.
      if (rescued) Object.assign(state, { mode: 'idle', expression: 'neutral' })
      rescued = false
      Object.assign(state, { resetCause: 'soft', storageFree: 1_480_000, storageTotal: 2_097_152, memoryTotal: 8_200_000, temp: 41, lag: 0 })
      started = Date.now()
      return
    }
    case 'files':
      await post('/api/device/report', { kind: 'files', free: state.storageFree, total: state.storageTotal, files: Object.entries(simFiles).map(([n, t]) => [n, t.length]) })
      log('Sent the list of my files.')
      break
    case 'read':
      if (!(cmd.name in simFiles)) {
        done.push({ id: cmd.id, ok: false, error: 'no such file' })
        return
      }
      await post('/api/device/report', { kind: 'file', name: cmd.name, size: simFiles[cmd.name].length, text: simFiles[cmd.name].slice(-6000), cut: simFiles[cmd.name].length > 6000 })
      log(`Sent ${cmd.name}.`)
      break
    case 'remove':
      delete simFiles[cmd.name]
      log(`Deleted ${cmd.name}.`)
      break
    case 'picture':
    case 'playing':
      // Its face shows the picture or the song until it is taken away, given another face, or its time is up.
      clearTimeout(panelTimer)
      Object.assign(state, cmd.on ? { mode: 'idle', expression: cmd.type, picture: cmd.type === 'picture' ? cmd.picture : '' } : { expression: idleExpression(), picture: '' })
      if (cmd.on && cmd.seconds) panelTimer = setTimeout(() => state.expression === cmd.type && Object.assign(state, { expression: idleExpression(), picture: '' }), cmd.seconds * 1000)
      break
    case 'music':
      state.music = true
      state.chest = 'music'
      log(`♪ Playing ${cmd.title ?? cmd.path}`)
      break
    case 'music_stop':
      state.music = false
      log('♪ Music stopped.')
      break
  }
  log(`✓ ${cmd.type} ${JSON.stringify({ ...cmd, id: undefined, type: undefined, audio: undefined })}`)
  done.push({ id: cmd.id, ok: true })
}

// Enter pats its head.
process.stdin.on('data', (chunk) => {
  const word = String(chunk).trim().toLowerCase()
  if (hasPresence && ['leave', 'arrive'].includes(word)) {
    const present = word === 'arrive'
    if (present === state.present) return
    state.present = present
    presentSince = Date.now()
    events.push({ type: 'presence', detail: present ? '1' : '0' })
    log(present ? 'Someone walked in.' : 'The room is empty.')
    if (present && state.mode === 'sleeping' && awaySleep && config?.presence?.wake !== false) {
      awaySleep = false
      lastActive = Date.now()
      Object.assign(state, { mode: 'idle', expression: 'surprised', chest: 'happy' })
      log('Oh! Awake again.')
    }
    return
  }
  if (hasKnob && ['+', '-', 'mute'].includes(word)) {
    if (knob.volume === null) Object.assign(knob, { volume: config?.voice.level ?? 70, muted: Boolean(config?.voice.muted) })
    if (word === 'mute') knob.muted = !knob.muted
    else knob.volume = Math.max(0, Math.min(100, knob.volume + (word === '+' ? 5 : -5)))
    if (word === '+') knob.muted = false
    events.push({ type: 'volume', detail: `${knob.volume},${knob.muted ? 1 : 0}` })
    log(knob.muted ? 'Face shows: SOUND OFF.' : `Face shows the volume ring at ${knob.volume}%.`)
    return
  }
  if (hasButtons && word.startsWith('press ')) {
    const [, button, press = 'tap'] = word.split(/\s+/)
    const act = config?.buttons?.[button]?.[press]
    if (!act) return log(`Nothing is set for ${button}, ${press}.`)
    events.push({ type: 'press', detail: `${button},${press},${act}` })
    wake('touch')
    log(act === 'ask' ? 'Asked the server.' : `I do that myself: ${act}.`)
    return
  }
  // Diagnostics, by hand: a crash report, a restart, a weak signal, a note.
  if (word === 'crash') {
    const text = `--- 412 s after start\nTraceback (most recent call last):\n  File "main.py", line 96, in start\n  File "picobot.py", line 934, in run\n  File "face.py", line 211, in tick\nMemoryError: memory allocation failed, allocating 28800 bytes\n`
    simFiles['error.log'] += text
    post('/api/device/report', { kind: 'crash', text }).then(() => log('Reported a crash and restarted.')).catch(() => {})
    Object.assign(state, { resetCause: 'soft' })
    started = Date.now()
    return
  }
  // Rescue mode: what the firmware reports after three crashes in a row. A restart from the portal ends it.
  if (word === 'rescue') {
    rescued = true
    Object.assign(state, { mode: 'rescue', expression: 'rescue' })
    events.push({ type: 'log', detail: 'It is in rescue mode|It crashed 3 times in a row and stopped trying. Update it or press Restart; the crash report says what went wrong.' })
    log('In rescue mode: waiting for Update or Restart.')
    return
  }
  if (word === 'weak' || word === 'strong') {
    state.rssi = word === 'weak' ? -86 : -52
    log(`Wi-Fi signal is now ${state.rssi} dBm.`)
    return
  }
  if (word === 'note') {
    events.push({ type: 'log', detail: 'Wi-Fi dropped and was joined again|' })
    return
  }
  const type = word === 'hold' ? 'hold' : word === 'button' ? 'button' : 'touch'
  events.push({ type })
  wake('touch')
  log(type === 'touch' ? 'Pat pat.' : type === 'hold' ? 'A long press.' : 'The talk button.')
})
process.stdin.on('error', () => {})

async function main() {
  log(`Simulated robot ${me.id} (firmware ${firmware}) talking to ${server}`)
  await pair()
  for (;;) {
    state.uptime = Math.round((Date.now() - started) / 1000)
    if ('temp' in state) Object.assign(state, { temp: 40 + Math.round(Math.sin(Date.now() / 600_000) * 30) / 10, freeMemory: 142000 - Math.round(Math.random() * 9000), rssi: state.rssi + Math.round(Math.random() * 2 - 1), lag: 40 + Math.round(Math.random() * 120) })
    try {
      const sent = done.splice(0)
      if (rescued) Object.assign(state, { mode: 'rescue', expression: 'rescue' })
      const a = await post('/api/device/heartbeat', { state, configVersion, done: sent, events: events.splice(0) })
      pollMs = Number(a.pollMs) || 2000
      if (a.config) {
        configVersion = a.config.version
        config = a.config
        Object.assign(knob, { volume: a.config.voice.level ?? knob.volume, muted: Boolean(a.config.voice.muted) })
        if (state.mode === 'idle') Object.assign(state, { expression: idleExpression(), chest: idleChest() })
        log(`Settings received (eyes ${a.config.face.eyeColor}, chest ${a.config.chest.idleAnimation}, resting face ${a.config.clock.enabled ? a.config.clock.face : 'off'}).`)
      }
      const w = a.weather ?? null
      if (JSON.stringify(w) !== JSON.stringify(weather)) {
        weather = w
        log(w ? `Weather: ${w.icon}, ${w.temp}°${w.unit}${w.hi !== null ? ` (high ${w.hi}, low ${w.lo})` : ''}.` : 'No weather from the server (set a place on Weather & calendar).')
      }
      for (const c of a.commands ?? []) await run(c)
    } catch (e) {
      if (e.status === 401) {
        log('The server forgot me: pairing again.')
        me.secret = randomBytes(24).toString('hex')
        writeFileSync(file, JSON.stringify(me))
        await pair()
      } else log(`Heartbeat failed: ${e.message}`)
    }
    // Now and then (every quarter of an hour or so), someone pats its head.
    if (Math.random() < 0.002) {
      events.push({ type: 'touch' })
      wake('touch')
    }
    rest()
    // The server says how soon to check in again: sooner while a story is being told.
    await sleep(Math.max(100, Math.min(5000, pollMs)))
  }
}
main()
