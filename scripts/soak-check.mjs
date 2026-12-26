// A long run in a short time: the built server with a handful of pretend robots that check in
// tens of thousands of times, are talked to, are sent commands, reminders and alerts, come and go,
// and (with a virtual robot beside them) a wake word session that is fed and dropped. It then looks
// at what a small home server would feel after months: how much memory the server holds on to, how
// big the database got, and whether every table that is meant to be trimmed was.
//
//   pnpm build && node scripts/soak-check.mjs [quiet check-ins per robot, default 15000]
//
// It takes about three minutes for the default. No MicroPython needed: the robots here are plain HTTP.
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startFakeAi } from './fake-ai.mjs'
import { startPortal, startSpeech } from './robot-check.mjs'

const BEATS = Number(process.argv[2]) || 15_000
const ROBOTS = 3

const freePort = () => new Promise((done, fail) => {
  const s = createServer()
  s.once('error', fail)
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address()
    s.close(() => done(port))
  })
})

let failed = 0
const ok = (good, what, detail = '') => {
  console.log(`  ${good ? 'ok  ' : 'FAIL'} ${what}${detail ? ` (${detail})` : ''}`)
  if (!good) failed++
}

const dataDir = mkdtempSync(join(tmpdir(), 'pico-bot-soak-'))
const ai = await startFakeAi(0, { thinkMs: 1, pieceMs: 0 })
const speech = await startSpeech()
process.env.WAKE_PORT = String(await freePort())
process.env.DOOR_PORT = String(await freePort())
process.env.PICO_BOT_DISCOVERY = 'off'
process.env.PICO_BOT_WARM_SPEECH = 'off'
const portal = await startPortal({ dataDir, port: await freePort(), aiPort: ai.port, speechPort: speech.port })

const rssMb = () => {
  const m = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${portal.child.pid}/status`, 'utf8'))
  return m ? Number(m[1]) / 1024 : 0
}

try {
  const robots = []
  for (let i = 0; i < ROBOTS; i++) {
    const id = `soak-${i}`
    const secret = `secret-of-${id}-0123456789abcdef`
    const headers = { 'x-robot-id': id, authorization: `Bearer ${secret}` }
    const hello = await portal.api('POST', '/api/device/announce', { id, secret, name: id, firmware: '0.17.0', board: 'simulator', capabilities: { audio: 'i2s', matrix: 'max7219', show: true, speedtest: true, life: 1 } })
    await portal.api('POST', `/api/discovery/${id}`, { code: hello.code })
    robots.push({ id, headers, done: [] })
  }
  await portal.api('PUT', '/api/settings/ai', { provider: 'anthropic' })
  const virtual = await portal.api('POST', '/api/virtual', {})
  const vHeaders = { 'x-robot-id': virtual.id, authorization: `Bearer ${virtual.secret}`, 'x-virtual-session': virtual.session }

  const beat = async (r, n, events = []) => {
    const answer = await portal.api('POST', '/api/device/heartbeat', { state: { mode: 'idle', uptime: 10 + n * 2, freeMemory: 2_000_000, rssi: -60, firmware: '0.17.0' }, done: r.done.splice(0), events }, r.headers)
    for (const c of answer.commands ?? []) {
      commands++
      r.done.push({ id: c.id, ok: true })
      // A voice that came with it is fetched, as a robot would.
      if (c.audio?.id) await fetch(`${portal.base}/api/device/audio/${c.audio.id}`, { headers: r.headers }).then((x) => x.arrayBuffer()).catch(() => null)
    }
  }
  let commands = 0
  const sentences = ['what time is it', 'tell me a joke', 'flip a coin', 'set a timer for one second', 'ask me a question', 'B', 'how are you', 'tell me something about the sea please', 'what is the weather', 'roll a dice']

  // First a busy stretch: talk, commands from the portal, reminders, alerts from outside, the robot
  // in the browser coming and going. (Voices are kept for five minutes, so memory rises here.)
  const BUSY = Math.max(400, Math.floor(BEATS / 5))
  console.log(`\n${ROBOTS} robots: ${BUSY} busy check-ins each, then ${BEATS} quiet ones`)
  const started = Date.now()
  for (let n = 0; n < BUSY; n++) {
    await Promise.all(robots.map((r, i) => beat(r, n, n % 50 === i ? [{ type: 'touch' }] : n % 211 === i ? [{ type: 'presence', detail: n % 2 ? '1' : '0' }] : n % 97 === i ? [{ type: 'log', detail: 'Wi-Fi lost|It came back after 4 seconds' }] : [])))
    if (n % 40 === 7) await portal.api('POST', `/api/robots/soak-${n % ROBOTS}/commands`, { type: 'expression', name: 'happy', seconds: 1 }).catch(() => null)
    if (n % 60 === 11) await portal.api('POST', `/api/robots/soak-${n % ROBOTS}/tell`, { text: sentences[(n / 60 | 0) % sentences.length] }).catch(() => null)
    if (n % 300 === 13) await portal.api('POST', '/api/notify', { text: `Note number ${n}` }).catch(() => null)
    if (n % 500 === 17) await portal.api('POST', '/api/reminders', { kind: 'timer', text: `thing ${n}`, seconds: 1 }).catch(() => null)
    // The robot in the browser: opened for a while, fed some microphone, closed again.
    if (n % 400 < 40) {
      await portal.api('POST', '/api/device/heartbeat', { state: { mode: 'idle', uptime: n } }, vHeaders).catch(() => null)
      if (n % 400 === 5) await fetch(`${portal.base}/api/device/wake/feed`, { method: 'POST', headers: { ...vHeaders, 'content-type': 'application/octet-stream' }, body: new Uint8Array(3 + 640) }).catch(() => null)
    }
  }
  console.log(`  busy stretch done: ${commands} commands carried out, ${Math.round(rssMb())} MB held`)

  // Then what a robot does nearly all of its life: it checks in, and now and then is touched.
  // Months of that must not cost the server anything.
  let early = 0
  let peak = 0
  for (let n = 0; n < BEATS; n++) {
    await Promise.all(robots.map((r, i) => beat(r, BUSY + n, n % 50 === i ? [{ type: 'touch' }] : [])))
    // (Node sizes its own heap over the first few thousand requests; after that it should be level.)
    if (n === Math.floor(BEATS / 2)) early = rssMb()
    if (n % 500 === 0) peak = Math.max(peak, rssMb())
    if (n % 5000 === 0 && n) console.log(`  ... ${n} quiet check-ins, ${Math.round(rssMb())} MB held`)
  }
  for (const r of robots) await beat(r, BUSY + BEATS)
  const late = rssMb()
  const seconds = (Date.now() - started) / 1000
  console.log(`  done in ${Math.round(seconds)} s (${Math.round(((BEATS + BUSY) * ROBOTS) / seconds)} check-ins a second)`)

  console.log('\nWhat is left behind')
  // Memory may wobble by a few MB; it must not keep climbing with the number of check-ins.
  ok(late - early < 20, 'the server does not hold on to more and more memory', `${Math.round(early)} MB half way through the quiet stretch, ${Math.round(late)} MB at its end, ${Math.round(peak)} MB at most`)
  const db = new DatabaseSync(join(dataDir, 'pico-bot.db'), { readOnly: true })
  const count = (sql) => db.prepare(sql).get().n
  const perRobot = (table) => count(`SELECT COALESCE(MAX(n), 0) AS n FROM (SELECT COUNT(*) AS n FROM ${table} GROUP BY robot_id)`)
  ok(perRobot('commands') <= 1050, 'commands are trimmed to the newest thousand a robot', `${perRobot('commands')}`)
  ok(perRobot('events') <= 500, 'events are trimmed to the newest 500 a robot', `${perRobot('events')}`)
  ok(perRobot('conversations') <= 500, 'conversations are trimmed', `${perRobot('conversations')}`)
  ok(count('SELECT COUNT(*) AS n FROM notifications') <= 550, 'what it told you is trimmed', `${count('SELECT COUNT(*) AS n FROM notifications')}`)
  ok(count('SELECT COUNT(*) AS n FROM reports') <= 400, 'diagnostics reports are trimmed', `${count('SELECT COUNT(*) AS n FROM reports')}`)
  ok(count('SELECT COUNT(*) AS n FROM kv') < 120, 'the small notes do not pile up', `${count('SELECT COUNT(*) AS n FROM kv')} kept`)
  ok(count(`SELECT COUNT(*) AS n FROM notifications WHERE robot_id = '${virtual.id}' AND delivery = 'missed'`) === 0, 'nothing was "missed" by the robot in the browser while its page was closed')
  ok(count("SELECT COUNT(*) AS n FROM commands WHERE status = 'sent' AND robot_id LIKE 'soak-%'") === 0, 'no commands are left hanging as "sent"', `${count("SELECT COUNT(*) AS n FROM commands WHERE status = 'sent' AND robot_id LIKE 'soak-%'")}`)
  db.close()
  const size = statSync(join(dataDir, 'pico-bot.db')).size / 1024 / 1024
  ok(size < 40, 'the database stays small', `${size.toFixed(1)} MB`)
  ok(!/unhandledRejection|uncaughtException/.test(portal.log), 'no stray errors in the server\'s log', (/\[(unhandledRejection|uncaughtException)\][^\n]*\n?[^\n]*/.exec(portal.log)?.[0] ?? '').slice(0, 300))
} finally {
  await portal.stop()
  speech.close()
  ai.close?.()
  rmSync(dataDir, { recursive: true, force: true })
}

console.log(failed ? `\n${failed} check${failed === 1 ? '' : 's'} failed` : '\nAll good')
process.exit(failed ? 1 : 0)
