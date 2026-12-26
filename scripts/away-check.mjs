// Away from home, checked with the real halves: the real robot firmware (under MicroPython's unix
// port, as in robot-check.mjs) against the real built server, its robots' door, and a stand-in for
// Tailscale Funnel made of the same Go proxy Tailscale uses (scripts/funnel-standin).
//
//   pnpm build && MICROPYTHON=/path/to/micropython node scripts/away-check.mjs
//
// It needs `go` and `openssl` on the PATH, and the name away.pico-bot.test pointing at this
// computer (it adds that line to /etc/hosts itself when it may). Without those it says so and
// checks nothing.
//
// The robot's home address goes through a little gate in this script, so "home" can be taken away
// (the robot is carried to the office) or replaced by a stranger's machine at the same address.
import { spawn, spawnSync } from 'node:child_process'
import { lookup } from 'node:dns/promises'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:https'
import { connect, createServer } from 'node:net'
import { createServer as createTlsServer } from 'node:tls'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeAi } from './fake-ai.mjs'
import { boardFrom, findMicropython, pair, powerOn, root, startPortal, startSpeech, until } from './robot-check.mjs'

const NAME = 'away.pico-bot.test'
const given = new Set()
/** A free port that is given out once, below the range the system picks its own from: otherwise something
 *  else could be handed the same one before it is used, and the portal would not start. */
async function spare() {
  for (;;) {
    const port = 20000 + Math.floor(Math.random() * 10000)
    if (given.has(port)) continue
    given.add(port)
    const free = await new Promise((done) => {
      const s = createServer()
      s.once('error', () => done(false))
      s.listen(port, '127.0.0.1', () => s.close(() => done(true)))
    })
    if (free) return port
  }
}

/** The robot's "home address": passes on to the portal, is gone, or is somebody else's machine. */
async function startGate(to) {
  const gate = { mode: 'home', seen: '', port: await spare() }
  const server = createServer((sock) => {
    sock.on('error', () => {})
    if (gate.mode === 'gone') return sock.destroy()
    if (gate.mode === 'stranger') {
      sock.on('data', (d) => {
        gate.seen += d
        sock.end('HTTP/1.0 404 Not Found\r\nContent-Type: text/html\r\nContent-Length: 9\r\n\r\nNot here.')
      })
      return
    }
    const up = connect(to, '127.0.0.1')
    up.on('error', () => sock.destroy())
    sock.pipe(up).pipe(sock)
  })
  await new Promise((done) => server.listen(gate.port, '127.0.0.1', done))
  gate.close = () => server.close()
  return gate
}

async function main() {
  const micropython = findMicropython()
  const missing = []
  if (!micropython) missing.push('micropython ($MICROPYTHON or on the PATH; tests/firmware/README.md says how to build it)')
  if (spawnSync('go', ['version']).status !== 0) missing.push('go')
  if (spawnSync('openssl', ['version']).status !== 0) missing.push('openssl')
  const named = () => lookup(NAME).then((a) => a.address === '127.0.0.1', () => false)
  if (!(await named())) {
    try {
      appendFileSync('/etc/hosts', `\n127.0.0.1 ${NAME}\n`)
    } catch { /* not allowed */ }
    if (!(await named())) missing.push(`the name ${NAME} (add "127.0.0.1 ${NAME}" to /etc/hosts)`)
  }
  if (missing.length) {
    console.log(`Nothing checked. Missing: ${missing.join('; ')}.`)
    process.exit(process.env.CI ? 1 : 0)
  }
  const results = []
  const check = (name, ok, detail = '') => {
    results.push({ name, ok })
    console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? `  (${detail})` : ''}`)
  }

  const work = mkdtempSync(join(tmpdir(), 'pico-away-check-'))
  const sh = (cmd, args, opts = {}) => {
    const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts })
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${r.stderr}`)
  }
  // A certificate authority of our own, and a certificate from it for the away name: what Let's
  // Encrypt and Tailscale do for a real Funnel address.
  sh('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:secp384r1', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '3', '-subj', '/CN=Away Check Root', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign'], { cwd: work })
  sh('openssl', ['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', 'leaf.key', '-out', 'leaf.csr', '-subj', `/CN=${NAME}`], { cwd: work })
  sh('sh', ['-c', `printf 'subjectAltName=DNS:${NAME}\\nbasicConstraints=CA:FALSE\\n' > ext.cnf && openssl x509 -req -in leaf.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out leaf.pem -days 2 -sha256 -extfile ext.cnf`], { cwd: work })
  sh('go', ['build', '-o', join(work, 'funnel-standin'), '.'], { cwd: join(root, 'scripts/funnel-standin'), env: { ...process.env, GOFLAGS: '-mod=mod', CGO_ENABLED: '0' } })
  // Two certificates a robot must refuse: one from the same authority but for somebody else's name
  // (anyone can get a Let's Encrypt certificate for a name of their own), and one for the right
  // name from an authority the robot was never told about.
  sh('openssl', ['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', 'other.key', '-out', 'other.csr', '-subj', '/CN=other.pico-bot.test'], { cwd: work })
  sh('sh', ['-c', `printf 'subjectAltName=DNS:other.pico-bot.test\\nbasicConstraints=CA:FALSE\\n' > other.cnf && openssl x509 -req -in other.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out other.pem -days 2 -sha256 -extfile other.cnf`], { cwd: work })
  sh('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', 'rogue.key', '-out', 'rogue.pem', '-days', '3', '-subj', `/CN=${NAME}`, '-addext', `subjectAltName=DNS:${NAME}`], { cwd: work })
  const ca = readFileSync(join(work, 'ca.pem'), 'utf8')

  const [port, doorPort, wakePort, awayPort] = [await spare(), await spare(), await spare(), await spare()]
  Object.assign(process.env, { DOOR_PORT: String(doorPort), WAKE_PORT: String(wakePort), PICO_BOT_DISCOVERY: 'off', NODE_EXTRA_CA_CERTS: join(work, 'ca.pem') })
  const ai = await startFakeAi(0)
  const speech = await startSpeech()
  const dataDir = join(work, 'data')
  const portal = await startPortal({ dataDir, port, aiPort: ai.port, speechPort: speech.port })
  const gate = await startGate(port)
  const startFunnel = () => spawn(join(work, 'funnel-standin'), ['-listen', `127.0.0.1:${awayPort}`, '-target', `https://127.0.0.1:${doorPort}`, '-cert', join(work, 'leaf.pem'), '-key', join(work, 'leaf.key')], { stdio: 'ignore' })
  let funnel = startFunnel()
  /** Somebody else's machine answering at the away address, with a certificate of its own. */
  const impostor = async (name) => {
    const it = { tries: 0, seen: '' }
    const server = createTlsServer({ cert: readFileSync(join(work, `${name}.pem`)), key: readFileSync(join(work, `${name}.key`)) }, (sock) => {
      sock.on('error', () => {})
      sock.on('data', (d) => {
        it.seen += d
        sock.write('HTTP/1.0 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}')
      })
    })
    server.on('connection', () => it.tries++)
    server.on('tlsClientError', () => {})
    await until(() => new Promise((done) => {
      server.once('error', () => done(false))
      server.listen(awayPort, '127.0.0.1', () => done(true))
    }), 10, 'the away address to be free')
    it.close = () => new Promise((done) => {
      server.closeAllConnections?.()
      server.close(done)
    })
    return it
  }
  const away = `https://${NAME}:${awayPort}`
  /** A request through the tunnel, as anybody on the internet could make it. */
  const outside = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((done, fail) => {
    const req = request(`${away}${path}`, { method, ca, agent: false, headers: { ...headers, ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) } }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d))
      res.on('end', () => done({ status: res.statusCode, text, headers: res.headers }))
    })
    req.on('error', fail)
    req.end(body)
  })
  let robot
  try {
    const { api } = portal
    await api('PUT', '/api/settings/weather', { enabled: false }).catch(() => {})
    await api('PUT', '/api/settings/voice', { listenSeconds: 20 })
    const dir = await boardFrom(portal, 'Pico', `http://127.0.0.1:${gate.port}`)
    const on = (env = {}) => powerOn(micropython, dir, { quiet: !process.env.DEBUG, env })
    robot = on()
    const onRobot = () => JSON.parse(readFileSync(join(dir, 'robot.json'), 'utf8'))
    const status = async () => (await api('GET', '/api/away')).robots[0]
    const by = (link, secure, seconds = 40) => until(async () => {
      const s = await status()
      return s?.online && s.link === link && s.secure === secure && (!secure || s.tlsMs !== null) ? s : null
    }, seconds, `the robot to check in by way of "${link}"`)
    const talk = async (sentence, seconds = 40) => {
      speech.heard = sentence
      // Just switched on, it checks in before it looks at its buttons: a short press in between is lost.
      await until(() => robot.see.config && robot.see.mode === 'idle', 20, 'the robot to be ready to talk')
      await new Promise((done) => setTimeout(done, 1000))
      const plays = robot.plays.length
      const began = Date.now()
      await robot.press()
      await until(() => robot.plays.length > plays, seconds, `an answer to "${sentence}"`)
      return { ...robot.plays.at(-1), took: (Date.now() - began) / 1000 }
    }

    console.log('\nAt home, before anything is set up')
    const id = await pair(portal, robot, 'Pico')
    // No greetings of its own: on a holiday "Merry Christmas!" would be taken for the answer to a question.
    await api('PUT', '/api/settings/quirks', { enabled: false })
    let s = await by('home', false)
    check('it checks in the plain way, as it always did', s.able && !onRobot().link?.away)
    check('the door is open, with its own certificate', (await api('GET', '/api/away')).door.open)

    console.log('\nSetting the away address')
    await api('PUT', '/api/settings/away', { enabled: true, url: away })
    await until(() => onRobot().link?.away === away, 20, 'the robot to learn the away address')
    check('the robot is told the address and keeps it', true)
    check('the Wi-Fi it was told on counts as home', (onRobot().homeNets ?? []).includes('home'), JSON.stringify(onRobot().homeNets))
    const test = await api('POST', '/api/away/test', { url: away })
    for (const step of test.steps) check(`test: ${step.label.toLowerCase()}`, step.ok === true, step.detail)
    await until(() => onRobot().link?.ca, 20, 'the robot to be told which authority signed the address')
    check('an address not signed by Let\'s Encrypt has its authority sent to the robot', true)

    console.log('\nTrying the away address from home')
    await api('POST', '/api/away/try', { robotId: id, to: 'away' })
    s = await by('away', true)
    check('it checks in through the tunnel, encrypted', true, `set up in ${s.tlsMs} ms on this computer`)
    let played = await talk('what time is it')
    check('a question goes up and the answer comes down through it', played.ok && played.bytes > 8000, `${played.bytes} bytes`)
    check('it stops listening when the speaker does, through the tunnel too (it would listen for 20 s)', played.took < 12, `${played.took.toFixed(1)} s`)
    played = await talk('Tell me a long story please')
    check('a long answer, made sentence by sentence, plays to its end', played.ok && played.bytes > 60000, `${played.bytes} bytes`)
    await api('POST', '/api/away/try', { robotId: id, to: 'home' })
    await by('home', false)
    check('and it goes back to the home connection when told', true)

    console.log('\nCarried to the office: another Wi-Fi, and home\'s address belongs to a stranger there')
    await api('POST', `/api/robots/${id}/commands`, { type: 'wifi', ssid: 'office', password: 'guest1234' })
    await until(() => (onRobot().networks ?? []).some((n) => n.ssid === 'office'), 20, 'the robot to remember the office Wi-Fi')
    const secret = onRobot().secret
    const home = onRobot().server ?? null
    await robot.unplug()
    gate.mode = 'stranger'
    gate.seen = ''
    const office = { BENCH_AIR: JSON.stringify({ office: ['guest1234', -60] }) }
    robot = on(office)
    s = await by('away', true, 60)
    check('it finds its way home through the away address by itself', s.ssid === 'office', `on "${s.ssid}"`)
    check('the stranger at home\'s address was asked who it is', /POST \/api\/device\/hello/.test(gate.seen))
    check('and was never told the robot\'s secret', !gate.seen.includes(secret) && !/authorization/i.test(gate.seen))
    check('the home address it had is still the one it keeps', (onRobot().server ?? null) === home && !(onRobot().homeNets ?? []).includes('office'))
    played = await talk('what time is it')
    check('it talks from the office', played.ok && played.bytes > 8000, `${played.bytes} bytes`)
    check('and stops listening when the speaker does', played.took < 12, `${played.took.toFixed(1)} s`)
    await api('PUT', '/api/settings/wake', { enabled: true })
    await until(() => /wake word listening/.test(robot.out.slice(-4000)), 40, 'the wake word connection through the tunnel')
    check('the wake word connection is made through the tunnel', true)
    await api('PUT', '/api/settings/wake', { enabled: false })
    const events = await api('GET', '/api/diagnostics').catch(() => null)
    check('the portal is told it is away', JSON.stringify(events ?? '').includes('away from home'))

    console.log('\nSomebody else answers at the away address (the name was taken over, or the office network lies about it)')
    funnel.kill()
    for (const [name, what] of [['other', 'a real certificate that is for another name'], ['rogue', 'a certificate for the right name from an authority it does not know']]) {
      const fake = await impostor(name)
      await until(() => fake.tries >= 2, 60, 'the robot to try the away address')
      await new Promise((r) => setTimeout(r, 1500))
      check(`it refuses ${what}`, fake.seen === '', fake.seen ? `it sent: ${fake.seen.slice(0, 60)}` : `${fake.tries} tries, nothing said`)
      await fake.close()
    }
    check('its pairing is untouched', onRobot().secret === secret)
    funnel = startFunnel()
    await by('away', true, 90)
    check('and it is back through the real address when that returns', true)

    console.log('\nWhat a stranger on the internet gets from the away address')
    for (const path of ['/', '/api/robots', '/api/settings', '/api/health', '/api/backup', '/login']) {
      const a = await outside(path)
      check(`${path} is not there`, a.status === 404 && a.headers['x-pico-door'] === '1', `HTTP ${a.status}`)
    }
    const hello = await outside('/api/device/announce', { method: 'POST', body: JSON.stringify({ id: 'pb-intruder', secret: 'a-secret-nobody-knows-here', name: 'Intruder' }) })
    check('a stranger cannot start a pairing through it', hello.status === 401 && !(await api('GET', '/api/discovery')).pending.length, `HTTP ${hello.status}`)
    const beat = await outside('/api/device/heartbeat', { method: 'POST', body: '{}', headers: { 'x-robot-id': id, authorization: 'Bearer not-the-secret-not-the-secret' } })
    check('nor check in as the robot without its secret', beat.status === 401, `HTTP ${beat.status}`)
    const other = await outside('/api/device/announce', { method: 'POST', body: JSON.stringify({ id: 'pb-somebody-else', secret: 'a-secret-nobody-knows-here' }), headers: { 'x-robot-id': id, authorization: `Bearer ${secret}` } })
    check('even a paired robot cannot bring a new one in from outside', other.status === 403, `HTTP ${other.status}`)
    const mistaken = await fetch(`${portal.base}/api/robots`, { headers: { 'tailscale-funnel-request': '?1' } })
    const page = await fetch(`${portal.base}/`, { headers: { 'tailscale-funnel-request': '?1' } })
    check('a tunnel pointed at the portal\'s port by mistake is turned away', mistaken.status === 403 && page.status === 403, `HTTP ${mistaken.status}, ${page.status}`)

    console.log('\nHome comes back in reach (without a restart)')
    gate.mode = 'home'
    await by('home', false, 100)
    check('it notices within a minute or so and goes back to the home connection', true)
    check('the Wi-Fi it found home on now counts as home too', (onRobot().homeNets ?? []).includes('office'))

    console.log('\nEncrypting at home too')
    await api('PUT', '/api/settings/away', { homeTls: true })
    s = await by('door', true)
    check('it moves to the encrypted door by itself', true, `set up in ${s.tlsMs} ms on this computer`)
    played = await talk('what time is it')
    check('and talks through it', played.ok && played.bytes > 8000, `${played.bytes} bytes`)
    await robot.unplug()
    robot = on(office)
    await by('door', true, 60)
    check('after a restart it goes straight back to the encrypted door', true)
    await api('PUT', '/api/settings/away', { homeTls: false })
    await by('home', false)
    check('switched off again, it returns to the plain connection', true)
  } catch (error) {
    check('the check ran to the end', false, error.message)
    if (robot) console.log(`\nThe robot's last lines:\n${robot.out.split('\n').slice(-30).join('\n')}`)
    console.log(`\nThe portal's last lines:\n${portal.log.split('\n').slice(-15).join('\n')}`)
  } finally {
    await robot?.unplug()
    funnel.kill()
    gate.close()
    await portal.stop()
    await ai.close()
    speech.close()
    rmSync(work, { recursive: true, force: true })
  }
  const failed = results.filter((x) => !x.ok).length
  console.log(`\n${results.length - failed} of ${results.length} checks passed.`)
  process.exit(failed ? 1 : 0)
}

main()
