// The real robot firmware against the real server, with nothing in between but pretend hardware.
// The built portal server hands out a firmware zip; MicroPython's unix port runs those files (as
// the firmware bench does, tests/firmware/README.md); the robot is paired, spoken to, interrupted
// mid-sentence, tested part by part, updated and reset. A stand-in AI (scripts/fake-ai.mjs) and a
// stand-in speech service take the place of Claude, Whisper and Piper.
//
//   pnpm build && MICROPYTHON=/path/to/micropython node scripts/robot-check.mjs
//
// The firmware bench tests the robot against a pretend server, and talk-check.mjs tests the server
// against a pretend robot. This is the one place the two real halves meet.
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { startFakeAi } from './fake-ai.mjs'
import { acceptWebSocket } from './ws-standin.mjs'

export const root = join(import.meta.dirname, '..')
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Waits until `look()` gives something, or says what it was waiting for. */
export async function until(look, seconds, what) {
  const end = Date.now() + seconds * 1000
  for (;;) {
    const got = await look()
    if (got) return got
    if (Date.now() > end) throw new Error(`waited ${seconds} s for ${what}`)
    await sleep(100)
  }
}

/**
 * A stand-in speech service. It "hears" whatever `speech.heard` says, and a voice is silence of the
 * right length. A recording that is sent while it is made (/hear) is "over" after `endAfter`
 * seconds of it; `hears` keeps how much of each one arrived before the sender stopped.
 */
export function startSpeech() {
  const speech = { heard: '', endAfter: 1.5, hears: [], port: 0, server: null, close: () => {} }
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const url = new URL(req.url, 'http://x')
    res.setHeader('content-type', 'application/json')
    if (url.pathname === '/health') return res.end(JSON.stringify({ ok: true }))
    if (url.pathname === '/stt') return res.end(JSON.stringify({ text: speech.heard, language: 'en' }))
    if (url.pathname === '/tts') {
      const { text, sample_rate: rate = 16000 } = JSON.parse(Buffer.concat(chunks).toString() || '{}')
      const samples = Math.round((rate * String(text).length * 65) / 1000)
      await sleep(Math.min(1500, String(text).length * 6))
      const header = Buffer.alloc(44)
      header.write('RIFF', 0); header.writeUInt32LE(36 + samples * 2, 4); header.write('WAVEfmt ', 8)
      header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22)
      header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34)
      header.write('data', 36); header.writeUInt32LE(samples * 2, 40)
      res.setHeader('content-type', 'audio/wav')
      return res.end(Buffer.concat([header, Buffer.alloc(samples * 2)]))
    }
    res.statusCode = 404
    res.end('{}')
  })
  server.on('upgrade', (req, socket) => {
    // (Another stand-in may answer the other sockets, such as the wake word's.)
    if (!req.url?.startsWith('/hear')) return void (server.listenerCount('upgrade') === 1 && socket.destroy())
    const peer = acceptWebSocket(req, socket)
    const one = { bytes: 0, told: false }
    speech.hears.push(one)
    const say = () => {
      peer.send(JSON.stringify({ event: 'text', text: speech.heard, speech: Boolean(speech.heard) }))
      peer.close()
    }
    peer.send(JSON.stringify({ event: 'ready' }))
    peer.onMessage = (data, binary) => {
      if (!binary) return void (!one.told && JSON.parse(String(data)).type === 'end' && say())
      if (!one.bytes && speech.heard) peer.send(JSON.stringify({ event: 'speech' }))
      one.bytes += data.length
      if (!one.told && one.bytes >= speech.endAfter * 32000) {
        one.told = true
        peer.send(JSON.stringify({ event: 'end', speech: Boolean(speech.heard) }))
        setTimeout(say, 200)
      }
    }
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    speech.port = server.address().port
    speech.server = server
    speech.close = () => server.close()
    resolve(speech)
  }))
}

/** Starts a built portal server (`serverDir` holds its .output) on a data folder. */
export async function startPortal({ serverDir = root, dataDir, port, aiPort, speechPort }) {
  const env = { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1', DATA_DIR: dataDir, SPEECH_URL: `http://127.0.0.1:${speechPort}`, ANTHROPIC_BASE_URL: `http://127.0.0.1:${aiPort}`, ANTHROPIC_API_KEY: 'test', OPENAI_BASE_URL: `http://127.0.0.1:${aiPort}/v1`, OPENAI_API_KEY: '', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' }
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(serverDir, '.output/server/index.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  const portal = { base: `http://127.0.0.1:${port}`, port, log: '', child }
  child.stdout.on('data', (d) => { portal.log += d })
  child.stderr.on('data', (d) => { portal.log += d })
  portal.stop = () => new Promise((resolve) => { child.once('close', resolve); child.kill() })
  portal.api = async (method, path, body, headers = {}) => {
    const res = await fetch(`${portal.base}${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await res.text()
    let data
    try { data = JSON.parse(text) } catch { data = text }
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 200)}`)
    return data
  }
  await until(() => portal.api('GET', '/api/health').catch(() => null), 30, 'the portal to start').catch((error) => {
    child.kill()
    throw new Error(`${error.message}\n${portal.log}`)
  })
  return portal
}

/** A "board": a folder holding exactly what the portal's firmware zip holds, as Thonny would copy it. */
export async function boardFrom(portal, name = 'Bench', serverUrl = portal.base) {
  const res = await fetch(`${portal.base}/api/firmware`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ board: 'firebeetle2_s3', robotName: name, wifiSsid: 'home', wifiPassword: 'secret', serverUrl, matrix: 'max7219', audio: true, servos: true, touch: 'none', presence: false, knob: true, pins: {} }) })
  if (!res.ok) throw new Error(`POST /api/firmware answered ${res.status}`)
  const dir = mkdtempSync(join(tmpdir(), 'pico-bot-board-'))
  for (const [path, bytes] of Object.entries(unzipSync(new Uint8Array(await res.arrayBuffer())))) writeFileSync(join(dir, path.split('/').pop()), bytes)
  return dir
}

/**
 * Powers a board on and keeps it on: when the firmware restarts itself (or falls over) it is started
 * again with the reset reason a real ESP32 would report, as the bench does.
 */
export function powerOn(micropython, dir, { quiet = true, env = {} } = {}) {
  const bench = join(root, 'tests/firmware')
  const robot = { dir, see: {}, plays: [], out: '', restarts: 0, codes: [], off: false, child: null }
  let orders = 0
  const start = (cause) => {
    const child = spawn(micropython, ['-X', 'heapsize=24M', join(bench, 'boot.py'), 'remote'], { cwd: dir, env: { ...process.env, BENCH_LIMIT: '900', BENCH_RESET_CAUSE: cause, BENCH_PLATFORM: 'esp32', ...env } })
    robot.child = child
    let rest = ''
    const take = (d) => {
      robot.out += d
      rest += d
      const lines = rest.split('\n')
      rest = lines.pop()
      for (const line of lines) {
        if (line.startsWith('SEE ')) robot.see = JSON.parse(line.slice(4))
        else if (line.startsWith('PLAY ')) robot.plays.push(JSON.parse(line.slice(5)))
        if (!quiet) console.log(`    robot: ${line}`)
      }
    }
    child.stdout.on('data', take)
    child.stderr.on('data', take)
    child.on('close', (code) => {
      robot.codes.push(code)
      if (robot.off) return
      // 42: machine.reset(); 99: a panic. Both read as a hard reset on an ESP32. Anything else is the plug being pulled.
      robot.restarts++
      robot.see = {}
      start(code === 42 || code === 99 ? '2' : '1')
    })
  }
  start('1')
  robot.order = (...lines) => {
    const name = `order-${String(++orders).padStart(4, '0')}.txt`
    writeFileSync(join(dir, `${name}.part`), lines.join('\n'))
    renameSync(join(dir, `${name}.part`), join(dir, name))
  }
  /** Hold the talk button (BOOT, IO0) for a moment. */
  robot.press = async (pin = 0, ms = 400) => {
    robot.order(`pin ${pin} 0`)
    await sleep(ms)
    robot.order(`pin ${pin} 1`)
  }
  robot.unplug = () => new Promise((resolve) => {
    robot.off = true
    if (robot.child.exitCode !== null) return resolve()
    robot.child.once('close', resolve)
    robot.child.kill('SIGKILL')
  })
  return robot
}

export function findMicropython() {
  for (const c of [process.env.MICROPYTHON, 'micropython']) {
    if (c && spawnSync(c, ['-c', 'import framebuf, asyncio, hashlib; print("ok")'], { encoding: 'utf8' }).stdout?.includes('ok')) return c
  }
  return null
}

/** Reads the pairing code off the robot's face and types it into the portal. Returns the robot's id. */
export async function pair(portal, robot, name) {
  const code = await until(() => (robot.see.text ?? []).join(' ').match(/\b\d{4}\b/)?.[0], 40, 'a pairing code on the face')
  const waiting = await until(async () => (await portal.api('GET', '/api/discovery')).pending[0], 10, 'the robot to show up as waiting')
  await portal.api('POST', `/api/discovery/${waiting.id}`, { code, name })
  await until(() => robot.see.mode === 'idle' && !robot.see.text, 30, 'the robot to settle after pairing')
  return waiting.id
}

async function main() {
  const micropython = findMicropython()
  if (!micropython) {
    console.log('No micropython found ($MICROPYTHON or on the PATH): nothing checked. tests/firmware/README.md says how to build it.')
    process.exit(process.env.CI ? 1 : 0)
  }
  const results = []
  const check = (name, ok, detail = '') => {
    results.push({ name, ok })
    console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? `  (${detail})` : ''}`)
  }
  const dataDir = mkdtempSync(join(tmpdir(), 'pico-robot-check-'))
  mkdirSync(dataDir, { recursive: true })
  const ai = await startFakeAi(0)
  const speech = await startSpeech()
  const port = 18600 + Math.floor(Math.random() * 400)
  let portal = await startPortal({ dataDir, port, aiPort: ai.port, speechPort: speech.port })
  let robot
  try {
    const { api } = portal
    await api('PUT', '/api/settings/weather', { enabled: false }).catch(() => {})
    await api('PUT', '/api/settings/voice', { listenSeconds: 20 })
    // Two networks in the air; it was built with the first.
    const air = { BENCH_AIR: JSON.stringify({ home: ['secret', -55], attic: ['loft1234', -40] }) }
    robot = powerOn(micropython, await boardFrom(portal, 'Pico'), { quiet: !process.env.DEBUG, env: air })
    // The robot's own version, which stays behind the server's when a release changes only the server.
    const version = /FIRMWARE_VERSION = '([^']+)'/.exec(readFileSync(join(root, 'server/utils/firmware.ts'), 'utf8'))[1]

    console.log('\nPairing')
    const id = await pair(portal, robot, 'Pico')
    const me = async () => (await api('GET', '/api/robots')).find((r) => r.id === id)
    check('the code on its face pairs it', (await me())?.status === 'paired' && (await me()).online)
    check('it says which version it runs', (await me()).firmware === version, (await me()).firmware)
    const history = () => api('GET', `/api/robots/${id}/conversations`)
    const queued = async () => (await api('GET', `/api/robots/${id}/commands`)).filter((c) => c.status === 'queued')
    const command = async (body) => {
      const made = await api('POST', `/api/robots/${id}/commands`, body)
      return until(async () => (await api('GET', `/api/robots/${id}/commands`)).find((c) => c.id === made.id && c.status !== 'queued' && c.status !== 'sent'), 30, `the robot to answer ${body.type}`)
    }
    /** Hold the button, "say" a sentence, and wait until it has answered and is quiet again. */
    const talk = async (sentence, seconds = 40) => {
      speech.heard = sentence
      const plays = robot.plays.length
      const began = Date.now()
      await robot.press()
      await until(() => robot.plays.length > plays, seconds, `an answer to "${sentence}"`)
      return { ...robot.plays.at(-1), took: (Date.now() - began) / 1000 }
    }

    console.log('\nTalking')
    let played = await talk('what time is it')
    check('it stops listening when the speaker does (it would listen for 20 s)', played.took < 10, `${played.took.toFixed(1)} s`)
    check('a built-in answer is heard, recorded to played', played.ok && played.bytes > 8000 && !played.cut, `${played.bytes} bytes`)
    check('the conversation is in the history', (await history())[0]?.heard === 'what time is it')
    played = await talk('Tell me a long story please')
    await until(async () => /proud ever since/.test((await history())[0]?.reply ?? ''), 20, 'the whole story in the history')
    check('an AI answer streamed sentence by sentence plays to its end', played.ok && !played.cut && played.bytes > 16000 * 2 * 8, `${(played.bytes / 32000).toFixed(1)} s of sound`)
    await until(() => robot.see.mode === 'idle', 20, 'it to rest after the story')

    console.log('\nInterrupting, with the knob (be quiet)')
    // The knob's push button on the FireBeetle is IO2.
    robot.order('cut 1500 2')
    played = await talk('Tell me a story, slowly')
    await sleep(3000)
    let newest = (await history())[0]
    check('a push on the knob stops it mid-sentence', played.cut && played.bytes < 16000 * 2 * 4, `${(played.bytes / 32000).toFixed(1)} s of sound`)
    check('the server drops the rest of the reply', newest.heard === 'Tell me a story, slowly' && !/proud ever since/.test(newest.reply) && newest.reply.length > 10, `kept "${newest.reply}"`)
    check('nothing more is waiting to be said', !(await queued()).some((c) => c.type === 'say' || c.type === 'listen'))
    await until(() => robot.see.mode === 'idle', 20, 'it to rest after being hushed')
    const settings = await api('GET', '/api/settings')
    check('that push did not mute it', !settings.sound.muted && !Object.values(settings.robots).some((own) => own.sound?.muted))

    console.log('\nInterrupting, with the talk button (wait, I meant...)')
    robot.order('cut 1500 0')
    speech.heard = 'Tell me a story, slowly'
    let plays = robot.plays.length
    await robot.press()
    await until(() => robot.plays.length > plays, 40, 'the story to start and be cut')
    check('the talk button stops it mid-sentence', robot.plays.at(-1).cut)
    // It is listening again by now: this is what it hears.
    speech.heard = 'why is the sky blue'
    plays = robot.plays.length
    await until(() => robot.plays.length > plays, 40, 'an answer to the second question')
    played = robot.plays.at(-1)
    await sleep(2500)
    const two = (await history()).slice(0, 2)
    check('it listens again at once and answers the new question in full', two[0]?.heard === 'why is the sky blue' && /forty-two, give or take/.test(two[0].reply) && played.ok && !played.cut, `"${two[0]?.reply.slice(0, 60)}", ${(played.bytes / 32000).toFixed(1)} s of sound`)
    check('the story it was telling stays cut short', two[1]?.heard === 'Tell me a story, slowly' && !/proud ever since/.test(two[1].reply), `heard "${two[1]?.heard}", kept "${two[1]?.reply}"`)
    await until(() => robot.see.mode === 'idle', 30, 'it to rest')

    console.log('\nCommands from the portal')
    let done = await command({ type: 'expression', name: 'happy', seconds: 1 })
    check('a face from the portal', done.status === 'done', done.error ?? '')
    done = await command({ type: 'selftest', part: 'chest' })
    const reports = async () => (await api('GET', '/api/diagnostics').catch(() => ({ reports: [] }))).reports ?? []
    await until(async () => (await reports()).some((r) => /Self-test|Check-up/.test(r.title)), 20, 'what the self-test found').catch(() => null)
    check('testing one part reports what it found', done.status === 'done' && (await reports()).some((r) => /Self-test|Check-up/.test(r.title) && r.level === 'info'), (await reports()).find((r) => /Self-test|Check-up/.test(r.title))?.detail?.slice(0, 80) ?? 'no report')

    await api('POST', `/api/robots/${id}/mic`, { seconds: 2 })
    const mic = await until(async () => { const c = (await api('GET', `/api/robots/${id}/mic`)).check; return ['done', 'failed'].includes(c.state) && c }, 20, 'what the microphone hears')
    check('the Mic & speaker page hears what the robot hears', mic.state === 'done' && mic.levels.length === 31 && mic.levels.every((l) => l.peak > 1000), mic.problem ?? mic.report?.title)
    await api('POST', `/api/robots/${id}/mic/play`)
    const echo = await until(async () => (await api('GET', `/api/robots/${id}/commands`)).find((c) => c.type === 'music' && c.status !== 'queued' && c.status !== 'sent'), 20, 'the recording to be played back')
    check('and plays it back on its own speaker', echo.status === 'done', echo.error ?? '')

    console.log('\nA birthday, and the face that was chosen')
    const today = (await api('GET', '/api/today')).timeZone
    const [month, day] = ['month', 'day'].map((part) => new Intl.DateTimeFormat('en-GB', { timeZone: today, [part]: '2-digit' }).format(new Date()).padStart(2, '0'))
    await api('PUT', '/api/settings/quirks', { ownerBirthday: `${month}-${day}`, liveliness: 0, chattiness: 0 })
    const looks = async () => { const s = (await me()).state; return `${s.expression} ${s.chest}` }
    const wears = (want, seconds, what) => until(async () => (await looks()).startsWith(want), seconds, what).then(() => true, () => false)
    await sleep(5000)
    check('on a birthday it keeps the face and chest that were chosen', await wears('neutral heartbeat', 20, 'the chosen look'), await looks())
    await api('PUT', `/api/settings/face?robot=${id}`, { followsDay: true })
    check('told that the day may change its look, it does', await wears('excited', 15, 'the birthday look'), await looks())
    await api('PUT', `/api/settings/face?robot=${id}`, { followsDay: false })
    check('and told not to, it has the chosen face and chest back within seconds', await wears('neutral heartbeat', 8, 'the chosen look again'), await looks())
    await api('PUT', '/api/settings/quirks', { ownerBirthday: '' })

    console.log('\nAnother Wi-Fi, picked in the portal')
    const networks = () => api('GET', `/api/robots/${id}/networks`)
    await command({ type: 'wifi_scan' })
    const near = (await until(async () => (await networks()).list, 15, 'the networks around it')).nets
    check('it tells which networks are around and which it knows', near.map((n) => `${n.ssid} ${n.rssi} ${n.known}`).join(', ') === 'attic -40 false, home -55 true', near.map((n) => `${n.ssid} ${n.rssi} dBm`).join(', '))
    done = await command({ type: 'wifi_join', ssid: 'attic', password: 'not this one' })
    check('a wrong password: it says so and is back on the one it had', done.status === 'failed' && /password/.test(done.error) && (await me()).state.ssid === 'home', done.error ?? '')
    done = await command({ type: 'wifi_join', ssid: 'attic', password: 'loft1234' })
    await until(async () => (await me()).state.ssid === 'attic', 15, 'it to check in from the other network')
    check('the right one: it moves, and keeps it as the one to try first', done.status === 'done' && (await me()).state.pick === 'attic' && (await networks()).join.status === 'done')
    check('the password is not in the portal\'s history', !JSON.stringify([await networks(), await api('GET', `/api/robots/${id}/commands`)]).includes('loft1234'))

    console.log('\nUpdating over Wi-Fi (the same version again: every file fetched, checked and swapped)')
    const before = robot.restarts
    await api('POST', `/api/robots/${id}/update`)
    await until(() => robot.restarts > before, 90, 'the robot to restart with the fetched files')
    await until(() => robot.see.mode === 'idle' && robot.see.version === version, 60, 'the robot to come back')
    await until(async () => { const u = (await me()).update; return !u || u.state === 'done' || u.state === 'current' }, 60, 'the portal to see the update through').catch(() => null)
    await until(() => !readdirSync(robot.dir).some((n) => n.endsWith('.old') || n.endsWith('.new') || n === 'update.json'), 60, 'the old files to be let go').catch(() => null)
    const left = readdirSync(robot.dir).filter((n) => n.endsWith('.old') || n.endsWith('.new') || n === 'update.json')
    check('it fetched every file, restarted, and let the old files go', left.length === 0 && (await me()).online, left.join(' ') || `restarted ${robot.restarts - before} time(s)`)
    check('no update was refused or rolled back', !(await reports()).some((r) => /went back|interrupted|refused|could not/i.test(`${r.title} ${r.detail}`)), (await reports()).map((r) => r.title).slice(0, 4).join('; '))

    console.log('\nThe server going away and coming back')
    await portal.stop()
    await until(() => robot.see.offline === true, 60, 'the robot to notice the server is gone')
    portal = await startPortal({ dataDir, port, aiPort: ai.port, speechPort: speech.port })
    await until(async () => (await portal.api('GET', '/api/robots')).find((r) => r.id === id)?.online && robot.see.offline === false, 60, 'the robot to find the server again')
    check('it finds the server again without a restart', robot.child.exitCode === null)
    played = await talk('what time is it')
    check('and still answers', played.ok && played.bytes > 8000)

    console.log('\nA robot that was reset (it lost its secret) comes back as itself')
    await robot.unplug()
    const kept = { history: (await portal.api('GET', `/api/robots/${id}/conversations`)).length }
    const state = JSON.parse(readFileSync(join(robot.dir, 'robot.json'), 'utf8'))
    delete state.secret
    writeFileSync(join(robot.dir, 'robot.json'), JSON.stringify(state))
    robot = powerOn(micropython, robot.dir, { quiet: !process.env.DEBUG })
    const asking = await until(async () => (await portal.api('GET', '/api/discovery')).pending.find((r) => r.id === id), 60, 'the reset robot to ask to be paired')
    const still = (await portal.api('GET', '/api/robots')).find((r) => r.id === id)
    check('it waits beside its old self, which keeps its place meanwhile', asking.again === true && still?.status === 'paired')
    const wrong = await portal.api('POST', `/api/discovery/${id}`, { code: '0000' }).then(() => 'accepted', (e) => e.message)
    check('a wrong code does not let it in', /400|403|429/.test(wrong), wrong.slice(0, 60))
    await pair(portal, robot, undefined)
    const back = (await portal.api('GET', '/api/robots')).find((r) => r.id === id)
    check('the code on its face brings it back with its name and history', back?.status === 'paired' && back.name === 'Pico' && (await portal.api('GET', `/api/robots/${id}/conversations`)).length === kept.history, `${back?.name}, ${kept.history} conversations`)
    played = await talk('what time is it')
    check('and it answers', played.ok && played.bytes > 8000)

    console.log('\nRemoving the robot, and pairing it again')
    await portal.api('DELETE', `/api/robots/${id}`)
    const again = await pair(portal, robot, 'Pico again')
    check('a removed robot shows a new code and can be paired again', again === id && (await portal.api('GET', '/api/robots')).find((r) => r.id === id)?.status === 'paired')
  } catch (error) {
    check('the check ran to the end', false, error.message)
    if (robot) console.log(`\nThe robot's last lines:\n${robot.out.split('\n').slice(-25).join('\n')}`)
    console.log(`\nThe portal's last lines:\n${portal.log.split('\n').slice(-15).join('\n')}`)
  } finally {
    await robot?.unplug()
    await portal.stop()
    await ai.close()
    speech.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
  const failed = results.filter((x) => !x.ok).length
  console.log(`\n${results.length - failed} of ${results.length} checks passed.`)
  process.exit(failed ? 1 : 0)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
