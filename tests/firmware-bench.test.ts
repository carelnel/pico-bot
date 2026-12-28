// Runs the robot's real firmware under MicroPython's unix port against pretend hardware and a
// pretend server (tests/firmware; README.md there says how). Each test is a situation the robot
// has to get through on a real desk: the Wi-Fi dropping, the server away, an update cut short,
// a crash at every start. Skipped where there is no `micropython` to run it with.
import { createHash } from 'node:crypto'
import dgram from 'node:dgram'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { describe, expect, it as base } from 'vitest'
import { boot, causeAfter, fakeServer, findMicropython, has, makeRobot, programFiles, read } from './firmware/bench'
import type { FakeServer, Run } from './firmware/bench'
import { CableReader } from '../shared/cable'
import { buildShow, showMs } from '../shared/demo'
import { partKeys } from '../shared/connected'
import { deviceReportSchema } from '../shared/protocol'
import { chimeMs, renderNotes } from '../shared/startup'
import { defaultTones, fromWire, robotTones } from '../shared/tones'

const mp = findMicropython()
// The version the firmware in this repository calls itself (server/utils/firmware.ts).
const VERSION = /FIRMWARE_VERSION = '([^']+)'/.exec(readFileSync('server/utils/firmware.ts', 'utf8'))![1]!
const RESET = 42
const PANIC = 99

/** Every test gets a pretend server of its own, so they can run side by side. */
const it = base.extend<{ server: FakeServer }>({
  server: async ({}, use) => { // eslint-disable-line no-empty-pattern
    const server = await fakeServer()
    await use(server)
    await server.stop()
  },
})
const run = (server: FakeServer, dir: string, scenario: string, env: Record<string, string> = {}) => boot(mp!, dir, scenario, server.port, env)
const passed = (r: Run) => { expect(r.result, r.out.slice(-3000)).toMatchObject({ ok: true }); return r.result! }

describe.skipIf(!mp).concurrent('firmware on the bench', { timeout: 240_000 }, () => {
  /** Starts again and again, as a board does after machine.reset() or a crash, until a run ends another way. */
  async function restarts(server: FakeServer, dir: string, scenario: string, env: Record<string, string> = {}, platform = 'esp32', first = '1') {
    const codes: (number | null)[] = []
    let cause = first
    let last: Run
    do {
      last = await run(server, dir, scenario, { ...env, BENCH_PLATFORM: platform, BENCH_RESET_CAUSE: cause })
      codes.push(last.code)
      cause = causeAfter(last.code, platform)
    } while ((last.code === RESET || last.code === PANIC) && codes.length < 12)
    return { codes, last }
  }
  const notesOf = (r: Run) => (r.result?.notes as string[]).join('\n')
  const digest = (dir: string) => Object.fromEntries(readdirSync(dir).filter((n) => n.endsWith('.py')).sort().map((n) => [n, createHash('sha1').update(readFileSync(join(dir, n))).digest('hex')]))

  describe('an ordinary day', () => {
    it('starts, pairs, takes its settings and runs commands', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:day'))
      expect(r.screen_errors).toEqual([])
      expect(r.lit).toBeGreaterThan(500)
      expect(r.state).toMatchObject({ mode: 'idle', resetCause: 'power', rssi: -55 })
    })

    it('shows its pairing code until someone pairs it', async ({ server }) => {
      server.state.paired = false
      const r = await run(server, await makeRobot(server.url), 'nets:pairing')
      passed(r)
      // And the portal's USB cable page can follow every step of it by what it prints.
      const cable = new CableReader()
      cable.feed(r.out)
      expect([...cable.reached]).toEqual(['start', 'wifi', 'server', 'pair'])
      expect(cable.robotId).toBe(server.state.announces[0].id)
      expect(cable.stuck).toBeNull()
    })

    it('lets the portal listen in on its microphone, at the loudness set there', async ({ server }) => {
      const { mics } = passed(await run(server, await makeRobot(server.url), 'basics:mic_check'))
      expect(mics.map((m: { bytes: number }) => m.bytes)).toEqual([64_000, 64_000])
      expect(mics.map((m: { shift: string }) => m.shift)).toEqual(['14', '13'])
      // One step is twice as loud.
      expect(mics[1].peak / mics[0].peak).toBeCloseTo(2, 1)
    })

    it('takes new settings that arrive in pieces, as long answers do over Wi-Fi', async ({ server }) => {
      expect(passed(await run(server, await makeRobot(server.url), 'basics:dribble')).volume).toBe(55)
    })

    it('keeps its settings when new ones cannot be used, and is sent them once, not every two seconds', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:unusable'))
      expect(r.volume).toBe(r.was)
      expect(r.sent).toBe(1)
      expect(r.notes).toHaveLength(1)
    })

    it('plays sounds to the end before switching the speaker off', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:speaker'))
      const [written, played] = r.beep
      // Two beeps, 120 + 160 ms of 16-bit sound at 16 kHz: all of it must have come out.
      expect(played).toBeGreaterThanOrEqual(0.28 * 32000)
      expect(written).toBeGreaterThan(played)
      expect(r.said).toBeGreaterThanOrEqual(16000)
      expect(r.say_ok).toBe(true)
    })

    it('refuses or ignores commands that make no sense, without stopping', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:nonsense'))
      expect(r.screen_errors).toEqual([])
      expect(r.refused).toBeGreaterThan(5)
    })

    it('records a question, sends it and plays the answer; a failed one ends with a sad face', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:talk'))
      expect(r.bytes).toBe(32768) // one second, in whole pieces
      expect(r.peak).toBeGreaterThan(1000)
    })

    it('stops recording when the server has heard the end of the sentence, and records to the longest otherwise', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:heard_enough'))
      expect(r.early).toBe('2')
      expect(r.pieces).toBe(true)
      // Told one second in: the recording ends there (nothing is filled up with silence), and so does the wait.
      expect(r.told).toBeGreaterThanOrEqual(32000)
      expect(r.told).toBeLessThan(48000)
      expect(r.told_ms).toBeLessThan(2500)
      // The "102" lost on the way: the answer itself, a little later, ends it.
      expect(r.lost).toBeLessThan(64000)
      expect(r.lost_ms).toBeLessThan(3000)
      // Never told: all four seconds.
      expect(r.whole).toBeGreaterThanOrEqual(128000)
      expect(r.whole).toBeLessThan(131000)
      expect(r.whole_ms).toBeGreaterThan(3900)
    })

    it('puts what it was asked for on its face in big letters, and brings the eyes back', async ({ server }) => {
      passed(await run(server, await makeRobot(server.url), 'basics:card'))
    })

    it('draws a die with its answer: it tumbles, lies still, and makes way for the eyes', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:sketch'))
      expect(r.pictures).toBeGreaterThan(5)
      expect(r).toMatchObject({ same: true, own: true, words: true, screen_errors: [] })
    })

    it('turns the knob into volume and the sensor into comings and goings', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:knob_and_sensor'))
      expect(r.turned).toBeGreaterThan(0)
      expect(r.screen_errors).toEqual([])
    })

    it('tells single, double and triple taps and holding apart on its touch buttons', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, { buttons: true }), 'basics:buttons'))
      expect(r.seen).toEqual([['left,tap,ask'], ['left,double,ask'], ['left,triple,ask'], ['left,hold,ask'], []])
      expect(r.soon, 'the server hears of a press at once').toBeLessThan(900)
      expect(r.talk, 'tap to talk does not wait for a second tap').toBeLessThan(400)
      expect(r).toMatchObject({ talks: 1, again: 1, screen_errors: [] })
      expect(r.short, 'a second tap ends the recording').toBeLessThan(3 * 32000)
    })

    it('has a conversation: a double tap, and it listens again after every answer', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, { buttons: true }), 'basics:conversation'))
      expect(r.first, 'it listens at the first of the two taps').toBeLessThan(400)
      // (The first recording was under way before it could know that a second tap would follow.)
      expect(r.double).toEqual(['tap', 'more', 'more', 'more'])
      expect(r.pressed).toEqual(['right,tap,talk', 'right,double,converse'])
      expect(r.single).toEqual(['tap'])
      expect(r.asked).toEqual(['tap', 'answer'])
      expect(r.lets_talk).toEqual(['tap', 'more', 'more'])
      expect(r.any).toEqual(['talk', 'more'])
      expect(r.cut).toEqual(['talk', 'talk'])
      expect(r.screen_errors).toEqual([])
    })

    it('has it through the wake word connection too', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, { buttons: true }), 'basics:wake_taps'))
      expect(r.told).toEqual(['listen', 'talk', 'enough'])
    })

    it('sounds a tone when it listens, when it heard you and when it heard nothing', async ({ server }) => {
      const tones = robotTones(defaultTones)
      const board = await makeRobot(server.url)
      server.state.config = { ...server.state.config, tones }
      const r = passed(await run(server, board, 'basics:tones'))
      expect(r.spoke).toEqual(['start', 'heard'])
      // Whole, and over quickly: it doesn't listen until then.
      const ms = (m: 'start' | 'heard') => chimeMs({ notes: fromWire(tones[m]) })
      expect(r.whole[0]).toBeGreaterThanOrEqual(ms('start') * 32)
      expect(r.whole[1]).toBeGreaterThanOrEqual(ms('heard') * 32)
      expect(r.took[0]).toBeLessThan(ms('start') + 150)
      expect(r.nobody).toEqual(['start', 'nothing'])
      expect(r).toMatchObject({ muted: [], muted_says: '0', off: [], said: '1' })
      expect(r.called).toEqual(['start', 'heard'])
      // Its button makes the sound also when the wake word is to be silent.
      expect(r.called_quietly).toEqual(['heard'])
      expect(r.no_words).toEqual(['heard', 'nothing'])
      expect(r.on_and_out).toEqual(['start', 'nothing'])
      const same = renderNotes(fromWire(tones.start), 70)!
      expect(r.samples).toBe(same.length)
      for (const [i, v] of (r.pcm as number[]).entries()) expect(Math.abs(v - same[i * 37]! * 32768)).toBeLessThan(260)
    })

    it('is hushed by any button, and forgets a question it could not ask', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, { buttons: true }), 'basics:buttons_quiet'))
      expect(r.spoke).toBeLessThan(3 * 32000)
      expect(r).toMatchObject({ hushed: [], left: [], late: [] })
    })

    it('tests its touch buttons one by one', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, { buttons: true }), 'basics:buttons_test'))
      expect(r.every).toContain('felt left and center and right')
      expect(r.some).toMatch(/felt left/)
      expect(r.stuck).toContain('center pressed the whole time')
    })

    it('leaves out a button that would keep the board from starting', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, { buttons: true, buttonsHigh: [] }), 'basics:buttons_wrong'))
      expect(r.fitted).toEqual(['left', 'center'])
      expect(JSON.stringify(r.trouble)).toContain('active low')
    })

    it('stops talking at once when the talk button is pressed, drops the rest and listens', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:cut_in'))
      // Six seconds of speech (192,000 bytes) were on their way; it was cut after about one.
      expect(r.spoke).toBeLessThan(64_000)
      expect(r.first.ok).toBe(true)
      expect(r.second).toMatchObject({ ok: false, error: 'interrupted' })
      // The server is told once, with how much sound came out (about a second: 32,000 bytes).
      expect(r.told).toHaveLength(1)
      expect(Number(r.told[0])).toBeGreaterThan(16_000)
      expect(Number(r.told[0])).toBeLessThan(64_000)
    })

    it('acts out a scene: arms move while it speaks, and its chest wears the scene\'s drawing', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:acting'))
      expect(r.ok).toBe(true)
      expect(r.spoke).toBeGreaterThan(64_000)
      // A cheer is about a second and a half of arm movement, in steps of a sound chunk (64 ms) or less.
      expect(r.during).toBeGreaterThan(15)
      expect(r.during).toBe(r.moves)
      expect(r.chest[0]).toBe('star')
    })

    it('plays music while it keeps checking in', async ({ server }) => {
      passed(await run(server, await makeRobot(server.url), 'basics:music'))
    })

    it('self-test looks at every part and says what the microphone hears', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:selftest'))
      expect(r.note).toMatch(/^Self-test\|screen shown, \d+\/\d+\/\d+ ms a frame \(worst \d+\), chest shown, speaker played, mic hears sound \(\d+%\), arms moved, sensor saw nobody, knob not touched$/)
      expect(r.dead).toMatch(/^Self-test: the mic has a problem\|no signal at all/)
    })

    it('looks which parts are connected, and says what is wrong with the wires', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'basics:find_parts'))
      type Row = [string, string, string]
      const of = (x: unknown, part: string) => (x as { parts: Row[] }).parts.find((p) => p[0] === part)!
      expect(deviceReportSchema.safeParse(r.fine).success).toBe(true)
      expect((r.fine as { parts: Row[] }).parts.map((p) => p[0])).toEqual([...partKeys])
      expect(of(r.loose, 'speaker')).toEqual(['speaker', 'missing', expect.stringContaining('not the tones')])
      expect(of(r.loose, 'sensor')[1]).toBe('missing')
      expect(of(r.loose, 'knob')).toEqual(['knob', 'missing', 'Nothing answers on its CLK and DT wires.'])
      for (const part of ['mic', 'speaker', 'sensor', 'knob']) expect(of(r.fine, part)[1], part).toBe('found')
      expect(of(r.fine, 'chest')[1]).toBe('ask')
      expect(of(r.swapped, 'speaker')).toEqual(['speaker', 'fault', expect.stringMatching(/^Two or more wires are swapped\. It does play with BCLK on IO4, LRC on IO9\./)])
      expect(of(r.beeping, 'speaker')).toEqual(['speaker', 'fault', expect.stringContaining('not the tones it was asked for')])
      expect(of(r.touching, 'speaker')).toEqual(['speaker', 'fault', 'The BCLK and DIN wires (IO9 and IO5) touch each other.'])
      expect(of(r.deaf, 'mic')[1]).toBe('missing')
      expect(of(r.deaf, 'speaker')[1]).toBe('ask')
      expect((r.fine as { pins: Record<string, number> }).pins).toMatchObject({ amp_bclk: 9, amp_lrc: 4, amp_din: 5 })
      expect(r.screen_errors).toEqual([])
    })

    it('switches sound on from the portal when its program was made without', async ({ server }) => {
      const dir = await makeRobot(server.url, { audio: false, servos: false })
      const first = await run(server, dir, 'basics:switch_on')
      expect(first.code, first.out.slice(-2000)).toBe(RESET)
      expect(passed(await run(server, dir, 'basics:switch_on', { BENCH_RESET_CAUSE: '2' }))).toMatchObject({ audio: true, servos: false, trouble: [] })
      // Made again without sound but with arms: what was switched on stays, and the arms are as the new file says.
      writeFileSync(join(dir, 'config.py'), read(dir, 'config.py').replace('SERVOS = False', 'SERVOS = True'))
      expect(passed(await run(server, dir, 'basics:switch_on', { BENCH_RESET_CAUSE: '2' }))).toMatchObject({ audio: true, servos: true })
      // A file made with sound is newer than having switched it off.
      const state = JSON.parse(read(dir, 'robot.json'))
      expect(state.parts.audio).toEqual([true, false])
      writeFileSync(join(dir, 'robot.json'), JSON.stringify({ ...state, parts: { ...state.parts, audio: [false, false] } }))
      writeFileSync(join(dir, 'config.py'), read(dir, 'config.py').replace('AUDIO = False', 'AUDIO = True'))
      expect(passed(await run(server, dir, 'basics:switch_on', { BENCH_RESET_CAUSE: '2' }))).toMatchObject({ audio: true })
    })

    it('asks the screen which chip it has, and takes no answer for no answer', async ({ server }) => {
      expect(passed(await run(server, await makeRobot(server.url), 'basics:screen_id')).said).toEqual([true, true, false, false])
    })

    it('half a minute of everything at once: memory stays put, drawing stays on the screen', async ({ server }) => {
      const { clockFaceKeys } = await import('../shared/clock')
      const r = passed(await run(server, await makeRobot(server.url), 'basics:soak', { BENCH_CLOCKS: clockFaceKeys.join(',') }))
      expect(r.screen_errors).toEqual([])
      expect(r.notes).toEqual([])
      expect(r.grew).toBeLessThan(40_000)
    })
  })

  describe('the network misbehaves', () => {
    it('gets through the router going away and coming back', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'nets:wifi_drop'))
      expect(r.notes.join()).toContain('Wi-Fi dropped and was joined again')
      expect(r.screen_errors).toEqual([])
    })

    it('gets through Wi-Fi that keeps dropping for a moment', async ({ server }) => {
      passed(await run(server, await makeRobot(server.url), 'nets:wifi_flaps'))
    })

    it('carries on alone while the server is off, and finds it again', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'nets:server_away'))
      expect(r.notes.join()).toContain('Back in touch with the server')
    })

    it('keeps its eyes moving while the server hangs, and gives up on a sound it cannot fetch', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'nets:server_hangs'))
      expect(r.lag).toBeLessThan(1000)
      expect(r.held).toBeLessThan(45_000)
    })

    it('starts a new pairing when the server no longer knows it', async ({ server }) => {
      const dir = await makeRobot(server.url)
      const first = await run(server, dir, 'nets:forgotten')
      expect(first.code, first.out).toBe(RESET)
      expect(JSON.parse(read(dir, 'robot.json')).secret).toBeUndefined()
      // A restart on purpose is not a crash.
      expect(read(dir, 'boot_fails').split(' ')[0]).toBe('0')
    })

    it('finds the server at a new address by asking the network', async ({ server }) => {
      const udp = dgram.createSocket('udp4')
      await new Promise<void>((resolve) => udp.bind(0, '127.0.0.1', resolve))
      udp.on('message', (msg, from) => {
        if (JSON.parse(msg.toString()).type === 'picobot.hello') udp.send(JSON.stringify({ type: 'picobot.server', url: server.url }), from.port, from.address)
      })
      try {
        const r = passed(await run(server, await makeRobot(server.url), 'nets:moved', { BENCH_UDP: String(udp.address().port) }))
        expect(r.saved).toBe(server.url)
      } finally { udp.close() }
    })

    it('opens its own hotspot when no known Wi-Fi is there, and joins the one typed into its page', async ({ server }) => {
      const dir = await makeRobot(server.url, { wifiSsid: 'gone' })
      const web = 18000 + Math.floor(Math.random() * 2000)
      const going = run(server, dir, 'starts:healthy', { BENCH_AIR: JSON.stringify({ cafe: ['latte', -60], other: ['x', -80] }), BENCH_WEB_PORT: String(web), BENCH_DNS_PORT: String(web + 1) })
      const http = (request: string) => new Promise<string>((resolve, reject) => {
        const sock = net.connect(web, '127.0.0.1', () => sock.write(request))
        let data = ''
        sock.on('data', (d) => { data += d })
        sock.on('end', () => resolve(data))
        sock.on('error', reject)
      })
      let page = ''
      for (let i = 0; i < 150 && !page; i++) {
        await new Promise((r) => setTimeout(r, 400))
        page = await http('GET / HTTP/1.1\r\nHost: x\r\n\r\n').catch(() => '')
      }
      expect(page).toContain('<option>cafe</option>')
      // A phone asking "am I online?" is sent to the page, and every name resolves to the robot.
      expect(await http('GET /generate_204 HTTP/1.1\r\nHost: connectivitycheck.gstatic.com\r\n\r\n')).toContain('302 Found')
      const udp = dgram.createSocket('udp4')
      const answer = await new Promise<Buffer>((resolve) => {
        udp.on('message', resolve)
        udp.send(Buffer.from('abcd01000001000000000000076578616d706c6503636f6d0000010001', 'hex'), web + 1, '127.0.0.1')
      })
      udp.close()
      expect([...answer.subarray(-4)]).toEqual([192, 168, 4, 1])
      const form = 'ssid=cafe&other=&password=latte&server='
      expect(await http(`POST /save HTTP/1.1\r\nHost: x\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: ${form.length}\r\n\r\n${form}`)).toContain('Saved')
      const r = passed(await going)
      expect(JSON.parse(read(dir, 'robot.json')).networks).toEqual([{ ssid: 'cafe', password: 'latte' }])
      expect(r.state.ssid).toBe('cafe')
    })
  })

  describe('away from home', () => {
    it('tells a stranger at home\'s address nothing when there is no away address to use', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'away:stranger'))
      expect(r.asked).toBeGreaterThan(0)
      expect(server.state.told).toEqual([])
    })

    it('keeps quiet when the Wi-Fi changes under it, and talks again at home', async ({ server }) => {
      const dir = await makeRobot(server.url)
      const r = passed(await boot(mp!, dir, 'away:roams', server.port, {}, 220_000))
      expect(r.route).toBe('home')
      expect(JSON.parse(read(dir, 'robot.json')).secret).toMatch(/^5ec7e7/)
    })

    it('finds a server that moved on a Wi-Fi it has never seen, once that server proves itself', async ({ server }) => {
      const udp = dgram.createSocket('udp4')
      await new Promise<void>((resolve) => udp.bind(0, '127.0.0.1', resolve))
      udp.on('message', (msg, from) => {
        if (JSON.parse(msg.toString()).type === 'picobot.hello') udp.send(JSON.stringify({ type: 'picobot.server', url: server.url }), from.port, from.address)
      })
      try {
        const r = passed(await run(server, await makeRobot('http://127.0.0.1:9'), 'away:moved', { BENCH_UDP: String(udp.address().port) }))
        expect(r.saved).toBe(server.url)
        expect(r.nets).toEqual(['home', 'office'])
        expect(r.told.every((path: string) => path !== '/api/device/hello')).toBe(true)
      } finally { udp.close() }
    })
  })

  describe('updating over Wi-Fi', () => {
    const newer = async (server: FakeServer, change: Record<string, string> = {}) => {
      // (The file that differs comes first, so that an update cut short has always changed something.)
      const files = { 'version.py': '', ...(await programFiles()), 'version.py': 'VERSION = "9.9.9"\n', ...change }
      server.state.files = files
      return { BENCH_FILES: Object.keys(files).join(',') }
    }

    it('fetches every file, restarts with the new version and then lets the old files go', async ({ server }) => {
      const dir = await makeRobot(server.url)
      const env = await newer(server)
      const first = await run(server, dir, 'updates:update', env)
      expect(first.code, first.out.slice(-2000)).toBe(RESET)
      // On trial: the old files are still there, in case the new ones don't start.
      expect(JSON.parse(read(dir, 'update.json'))).toMatchObject({ state: 'trial', version: '9.9.9', from: VERSION })
      expect(has(dir, 'picobot.py.old')).toBe(true)
      const r = passed(await run(server, dir, 'updates:after', { BENCH_RESET_CAUSE: '2' }))
      expect(r.version).toBe('9.9.9')
      expect(r.left).toEqual([])
      expect(r.unauthorised).toEqual([])
      expect(r.state.resetCause).toBe('soft')
      expect(server.state.reports.some((x: { kind: string }) => x.kind === 'progress')).toBe(true)
    })

    it('puts the changed files back when the swap itself fails (a full flash), and carries on', async ({ server }) => {
      const dir = await makeRobot(server.url)
      const env = await newer(server)
      const before = digest(dir)
      const r = passed(await run(server, dir, 'updates:full', env))
      expect(r).toMatchObject({ done_ok: false, left: [], alive: true, mode: 'idle' })
      // Not half of each version: every file is the one it had.
      expect(digest(dir)).toEqual(before)
    })

    for (const [what, fault, error] of [
      ['a download that stops half way', { cut: { 'picobot.py': 2000 } }, /picobot\.py: got 2000 of/],
      ['a file that arrives damaged', { corrupt: { 'face.py': true } }, /face\.py arrived damaged/],
      ['a file that is missing on the server', { missing: 'clock.py' }, /clock\.py: HTTP 404/],
    ] as const) {
      it(`refuses ${what}, keeps the version it has and carries on`, async ({ server }) => {
        const dir = await makeRobot(server.url)
        const env = await newer(server)
        const before = digest(dir)
        if ('missing' in fault) server.state.files = Object.fromEntries(Object.entries(server.state.files).filter(([name]) => name !== fault.missing))
        else Object.assign(server.state, fault)
        const r = passed(await run(server, dir, 'updates:update', env))
        expect(r).toMatchObject({ done_ok: false, left: [], alive: true, mode: 'idle' })
        expect(r.error).toMatch(error)
        expect(digest(dir)).toEqual(before)
      })
    }

    it('refuses a file that is not a program (a server sending byte values instead of text)', async ({ server }) => {
      const dir = await makeRobot(server.url)
      const env = await newer(server, { 'chest.py': '35,32,84,104,101,32,56,120,56\n' })
      server.state.noHash = true
      const r = passed(await run(server, dir, 'updates:update', env))
      expect(r.error).toMatch(/chest\.py is not a whole program file/)
      expect(r.left).toEqual([])
    })

    it('puts the old files back when the power goes in the middle of the swap', async ({ server }) => {
      const dir = await makeRobot(server.url)
      const before = digest(dir)
      const first = await run(server, dir, 'updates:interrupted', await newer(server))
      expect(first.code, first.out.slice(-2000)).toBe(PANIC)
      expect(JSON.parse(read(dir, 'update.json')).state).toBe('swap')
      expect(digest(dir)).not.toEqual(before)             // half old, half new
      const { codes, last } = await restarts(server, dir, 'updates:after')
      expect(codes).toEqual([RESET, 0])                   // undo, start cleanly, run
      const r = passed(last)
      expect(r.version).toBe(VERSION)
      expect(r.left).toEqual([])
      expect(digest(dir)).toEqual(before)
      expect(notesOf(last)).toContain('An update was interrupted')
    })

    for (const platform of ['esp32', 'rp2']) {
      it(`goes back to the old version when the new one will not start (${platform})`, async ({ server }) => {
        const dir = await makeRobot(server.url)
        const before = digest(dir)
        const env = { ...(await newer(server, { 'face.py': 'raise RuntimeError("this version is broken")\n' })), BENCH_PLATFORM: platform }
        const first = await run(server, dir, 'updates:update', env)
        expect(first.code, first.out.slice(-2000)).toBe(RESET)
        const { codes, last } = await restarts(server, dir, 'updates:after', {}, platform, causeAfter(RESET, platform))
        // Two failed starts of the new version, then the undo, then the old version runs.
        expect(codes).toEqual([RESET, RESET, RESET, 0])
        const r = passed(last)
        expect(r.version).toBe(VERSION)
        expect(r.left).toEqual([])
        expect(digest(dir)).toEqual(before)
        expect(notesOf(last)).toContain(`It went back to version ${VERSION}`)
        expect(server.state.reports.some((x: { kind: string, text?: string }) => x.kind === 'crash' && x.text?.includes('this version is broken'))).toBe(true)
      })
    }
  })

  describe('starting when something is wrong', () => {
    it('restarts its animation after a passing error, and writes the error down', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'starts:stumbles'))
      expect(r.notes.join()).toContain('Its face and chest animation stopped and was started again')
      expect(r.logged).toBe(true)
    })

    it('restarts cleanly when its animation cannot be saved', async ({ server }) => {
      const dir = await makeRobot(server.url)
      const first = await run(server, dir, 'starts:freezes')
      expect(first.code, first.out.slice(-2000)).toBe(RESET)
      expect(read(dir, 'error.log')).toContain('a face that cannot be drawn')
    })

    for (const platform of ['esp32', 'rp2']) {
      it(`after three crashes in a row it stops restarting and waits in rescue mode (${platform})`, async ({ server }) => {
        const dir = await makeRobot(server.url, { files: { 'chest.py': 'raise RuntimeError("broken on purpose")\n' } })
        const { codes, last } = await restarts(server, dir, 'starts:in_rescue', { BENCH_WATCH: '0' }, platform)
        // Crash and restart twice; the third crash goes straight into rescue mode, with no restart.
        expect(codes, last.out.slice(-3000)).toEqual([RESET, RESET, 0])
        expect(passed(last).error).toContain('rescue mode')
        expect(server.state.heartbeats.some((h: { mode: string }) => h.mode === 'rescue')).toBe(true)
        expect(server.state.events.some((e: { detail?: string }) => e.detail?.startsWith('It is in rescue mode'))).toBe(true)
        expect(server.state.reports.some((x: { kind: string, text?: string }) => x.kind === 'crash' && x.text?.includes('broken on purpose'))).toBe(true)
      })
    }

    it('a robot in rescue mode can be updated from the portal and then runs again', async ({ server }) => {
      const dir = await makeRobot(server.url, { files: { 'chest.py': 'raise RuntimeError("broken on purpose")\n' } })
      const files = { ...(await programFiles()), 'version.py': 'VERSION = "9.9.9"\n' }
      server.state.files = files
      const env = { BENCH_WATCH: '0', BENCH_FILES: Object.keys(files).join(','), BENCH_RESET_CAUSE: '2' }
      // Two crashes; the third start ends in rescue mode, takes the update and restarts with it.
      for (let i = 0; i < 3; i++) {
        const r = await run(server, dir, 'starts:rescued', env)
        expect(r.code, r.out.slice(-3000)).toBe(RESET)
      }
      expect(server.state.heartbeats.some((h: { mode: string }) => h.mode === 'rescue')).toBe(true)
      server.state.heartbeats = []
      // boot_fails says 0 again (a restart on purpose), so the fixed version gets its three tries.
      const r = passed(await run(server, dir, 'updates:after', { BENCH_RESET_CAUSE: '2' }))
      expect(r.version).toBe('9.9.9')
      expect(r.left).toEqual([])
    })

    it('unplugging it starts the count afresh', async ({ server }) => {
      const dir = await makeRobot(server.url)
      writeFileSync(join(dir, 'boot_fails'), '3 0')
      const r = passed(await run(server, dir, 'starts:healthy', { BENCH_RESET_CAUSE: '1' }))
      expect(r.state.mode).toBe('idle')
    })

    it('sets saved settings aside when they make it crash at every start', async ({ server }) => {
      const dir = await makeRobot(server.url, { files: { 'settings.json': JSON.stringify({ version: 7, face: { brightness: 'very' }, chest: 5 }) } })
      const { codes, last } = await restarts(server, dir, 'starts:healthy')
      expect(codes, last.out.slice(-3000)).toEqual([RESET, RESET, 0])
      const r = passed(last)
      expect(r.notes.join()).toContain('Its saved settings were set aside')
      expect(r.files).toContain('settings.bad.json')
    })

    it('leaves out a sensor whose pin belongs to the board itself, instead of dying on it', async ({ server }) => {
      const dir = await makeRobot(server.url, { presence: false, knob: false, files: { 'robot.json': JSON.stringify({ parts: { presence_pin: 35, enc_clk: 17, enc_dt: 47, enc_sw: -1 } }) } })
      const r = passed(await run(server, dir, 'starts:healthy'))
      expect(r.presence).toBe(false)
      expect(r.knob).toBe(false)
      expect(r.notes.join('\n')).toMatch(/Its presence sensor did not start\|pin 35 belongs to the board's own memory/)
      expect(r.notes.join('\n')).toMatch(/Its volume knob did not start\|pin 17 is already used by the screen/)
    })

    it('forgets pins that were just added from the portal when the board cannot start with them', async ({ server }) => {
      const dir = await makeRobot(server.url, { presence: false, knob: false, files: { 'robot.json': JSON.stringify({ partsNew: true, parts: { presence_pin: 45 } }) } })
      const { codes, last } = await restarts(server, dir, 'starts:healthy', { BENCH_BAD_PINS: '45' }, 'esp32', '2')
      expect(codes, last.out.slice(-3000)).toEqual([PANIC, PANIC, 0])
      const r = passed(last)
      expect(r.presence).toBe(false)
      expect(r.notes.join()).toContain('The pins just added were forgotten')
    })

    it('carries on without a part that will not start', async ({ server }) => {
      const dir = await makeRobot(server.url)
      const r = passed(await run(server, dir, 'starts:healthy', { BENCH_PWM_FAILS: '7,8' }))
      expect(r.notes.join('\n')).toMatch(/Its arms did not start/)
      expect(r.state.mode).toBe('idle')
    })

    it('moves its arms one at a time at start, and not at all when the power keeps dipping', async ({ server }) => {
      const dir = await makeRobot(server.url)
      const normal = passed(await run(server, dir, 'starts:healthy'))
      expect(normal.arms_moved).toBeGreaterThan(0)
      expect(normal.chime).toBeGreaterThan(0)
      rmSync(join(dir, 'boot_fails'), { force: true })
      // Four starts in a row that lose power in their first minute. On an ESP32 that reads as "plugged in".
      for (let i = 0; i < 4; i++) expect((await run(server, dir, 'starts:dies', { BENCH_RESET_CAUSE: '1' })).code).toBe(PANIC)
      const r = passed(await run(server, dir, 'starts:healthy', { BENCH_RESET_CAUSE: '1' }))
      expect(r.arms_moved).toBe(0)
      expect(r.chime).toBe(0)
      expect(r.notes.join()).toContain('It keeps losing power just after starting')
    })
  })

  describe('which Wi-Fi it is on', () => {
    const two = { BENCH_AIR: JSON.stringify({ home: ['secret', -80], strong: ['big', -45], open: ['', -60], neighbour: ['?', -50] }) }
    const knows = (extra = {}) => ({ files: { 'robot.json': JSON.stringify({ paired: true, lastNet: 'home', networks: [{ ssid: 'strong', password: 'big' }], ...extra }) } })

    it('joins the strongest network it knows at power-on, not the one it was on last', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, knows()), 'wifi:start', two))
      expect(r.calls).toEqual([['scan'], ['connect', 'strong']])
    })

    it('joins the strongest of several access points with one name', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'wifi:start', { BENCH_POINTS: JSON.stringify({ home: [-83, -48, -70] }) }))
      expect(r).toMatchObject({ calls: [['scan'], ['connect', 'home', 1]], rssi: -48 })
    })

    it('joins the network picked in the portal first, however weak, and another when that one is gone', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, knows({ pick: 'home' })), 'wifi:start', two))
      expect(r).toMatchObject({ ssid: 'home', pick: 'home' })
      const gone = passed(await run(server, await makeRobot(server.url, knows({ pick: 'home' })), 'wifi:start', { BENCH_AIR: JSON.stringify({ strong: ['big', -45] }) }))
      expect(gone.ssid).toBe('strong')
    })

    it('joins a network that hides its name as it did before', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'wifi:start', { BENCH_HIDE: '1' }))
      expect(r.calls).toEqual([['scan'], ['connect', 'home']])
    })

    it('tells the portal what is around, known or not, while its face carries on', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, knows()), 'wifi:look', two))
      expect(r.lists[0]).toEqual([['strong', -45, 1, 1, 1], ['neighbour', -50, 1, 1, 0], ['open', -60, 0, 1, 0], ['home', -80, 1, 1, 1]])
      expect(r.lists.at(-1)[0]).toEqual(['cafe', -35, 1, 1, 0])
      expect(r.frames).toBeGreaterThan(25)
      expect(r.lag).toBeLessThan(500)
      expect(r).toMatchObject({ on: 'strong', mode: 'idle' })
    })

    it('changes network when told, keeps it only when it works, and is never lost', async ({ server }) => {
      const steps = [{ ssid: 'home' }, { ssid: 'neighbour', password: 'guess' }, { ssid: 'nowhere', password: 'x' }, { ssid: 'unknown' }, { ssid: 'open', password: '' }]
      const r = passed(await run(server, await makeRobot(server.url, knows()), 'wifi:join', { ...two, BENCH_JOIN: JSON.stringify(steps) }, 160_000))
      const [home, wrong, nowhere, unknown, open] = r.steps
      expect(home).toMatchObject({ done: true, ssid: 'home', pick: 'home', told: 'home' })
      // It goes back to what was picked before, and doesn't keep a password that didn't work.
      expect(wrong).toMatchObject({ done: false, ssid: 'home', pick: 'home', known: ['strong'] })
      expect(wrong.error).toContain('password is probably wrong')
      expect(nowhere).toMatchObject({ done: false, ssid: 'home', error: 'nowhere is not in range.' })
      expect(unknown).toMatchObject({ done: false, ssid: 'home', error: 'It does not know the password of unknown.' })
      expect(open).toMatchObject({ done: true, ssid: 'open', pick: 'open', known: ['strong', 'open'] })
      expect(r.mode).toBe('idle')
    }, 170_000)

    it('comes back from a network where the server is out of reach, and tries that one last from then on', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'wifi:join', { ...two, BENCH_DEAF: '["strong"]', BENCH_JOIN: JSON.stringify([{ ssid: 'strong', password: 'big' }]) }, 160_000))
      expect(r.steps[0]).toMatchObject({ done: false, ssid: 'home', noServer: ['strong'], known: [], error: 'It joined strong, but could not reach the server from there.' })
    }, 170_000)

    it('finds the server on another network it knows when the strongest has no way to it', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, knows()), 'wifi:deaf_start', two, 120_000))
      expect(r).toMatchObject({ ssid: 'home', noServer: ['strong'], offline: false })
      expect(r.notes.join()).toContain('It changed to another Wi-Fi')
    }, 130_000)

    it('ends up on the strongest again when the server was simply off', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, knows()), 'wifi:server_off', two, 140_000))
      expect(r.ssid).toBe('strong')
      expect(r.noServer ?? []).toEqual([])
    }, 150_000)
  })

  describe('how it runs', () => {
    it('asks the radio to join before the power-on show, and is on the Wi-Fi when the show ends', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'running:quick_join'))
      // One look around and one request to join, nothing called off.
      expect(r.calls).toEqual([['scan'], ['connect', 'home']])
      expect(r.last).toBe('home')
      expect(r.joined_ms).toBeLessThan(2000)   // (the show takes three seconds)
    })

    it('joins another network it knows when the one from last time is not there', async ({ server }) => {
      const state = JSON.stringify({ lastNet: 'office', networks: [{ ssid: 'office', password: 'x' }, { ssid: 'cafe', password: 'latte' }] })
      const dir = await makeRobot(server.url, { files: { 'robot.json': state } })
      const r = passed(await run(server, dir, 'running:quick_join', { BENCH_AIR: JSON.stringify({ cafe: ['latte', -60] }) }))
      expect(r.calls).toEqual([['scan'], ['connect', 'cafe']])
      expect(r.on).toBe(true)
      expect(r.last).toBe('cafe')
    })

    it('keeps its face moving when its voice stops arriving, gives up in seconds, and can be hushed while it waits', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'running:stalls'))
      expect(r.held).toBeGreaterThan(6000)      // the second that arrived, then six of waiting
      expect(r.held).toBeLessThan(11_000)       // not the connection's own half minute, and no miming afterwards
      expect(r.stood).toBeLessThan(400)
      expect(r.hush).toBeLessThan(4500)         // "be quiet" two and a half seconds into waiting for a sound that never comes
      expect(r.hush_frames).toBeGreaterThan(30)
      expect(r.interrupted).toBe(true)
      expect(r.mode).toBe('idle')
      expect(r.speaker_left_on).toEqual([])
    })

    it('lets go of music that stops arriving, without standing still while it waits', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'running:music_stalls'))
      expect(r.lag).toBeLessThan(400)
      expect(r.beats).toBeGreaterThan(5)
      expect(r.frames).toBeGreaterThan(60)
      expect(r.gave_up).toBeLessThan(9000)
      expect(r.speaker_left_on).toEqual([])
    })

    it('notices a wake word connection that died without a word, so the talk button works again', async ({ server }) => {
      server.state.config.wake = { enabled: true, port: server.state.wakePort }
      const r = passed(await run(server, await makeRobot(server.url), 'running:wake_word'))
      expect(r.noticed).toBeLessThan(30_000)
      expect(r.sessions).toBeGreaterThanOrEqual(2)
    })

    it('still works properly after weeks without a restart', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'running:weeks'))
      expect(r).toMatchObject({ volume: 33, away: true, beat: true, door_off: null, uptime_days: 20 })
    })

    it('stays quick with nothing plugged in yet, and says which part does not answer', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url, { touch: 'cst816s', presence: false, knob: false }), 'running:bare', { BENCH_I2C_SLOW: '50' }))
      expect(r.asked).toBeLessThan(8)           // not seventeen times a second, 50 ms each
      expect(r.lag).toBeLessThan(150)
      expect(r.frames_a_second).toBeGreaterThan(15)
      expect(r.notes.join('\n')).toContain('Its touch sensor is not answering')
      expect(r.trouble).toEqual([])
      expect(r.peak).toBe(0)
    })

    it('does not read its files or measure its storage at every check-in', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'running:thrifty'))
      expect(r.state_reads).toBeLessThanOrEqual(3)       // (the ones for adding the network)
      expect(r.storage_reads).toBeLessThanOrEqual(1)
      expect(r.networks).toEqual(['office', 'home'])
    })
  })

  describe('everything at once', () => {
    // Each seed is another order of the same things. BENCH_SEEDS=11,12,13 tries others; BENCH_SECONDS makes it longer.
    const seeds = (process.env.BENCH_SEEDS ?? '1,2,3').split(',').map(Number)
    it.for(seeds)('comes to rest as its usual self after a minute of everything in a random order (seed %d)', { timeout: 460_000 }, async (seed, { server }) => {
      server.state.config.demo = { on: false, score: JSON.parse(JSON.stringify(buildShow({ greeting: 'HELLO', message: 'Hi!' }))) }
      server.state.audio = Buffer.alloc(24000)
      const r = passed(await boot(mp!, await makeRobot(server.url, { touch: 'pad' }), 'together:mayhem', server.port, { BENCH_SEED: String(seed) }, 450_000))
      if (process.env.BENCH_SHOW) console.log(JSON.stringify(r))
      expect(r.screen_errors).toEqual([])
      expect(r.log).toBe('')
      expect(r.trouble).toEqual([])
      expect(r.grew).toBeLessThan(40_000)
      expect(r.modules).toEqual([])
    })
  })

  describe('a picture or a song on its face', () => {
    it('shows the picture dot for dot, fetches it once, and lets words, time and the portal end it', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'panels:picture'))
      expect(r.state).toMatchObject({ expression: 'picture', picture: 'abc123abc123', mode: 'idle' })
      expect(r).toMatchObject({ fetched: 1, left: ['pic-def456def456.raw'], refused: true, mode: 'eyes', screen_errors: [] })
      expect((r.after as string[]).some((n) => n.endsWith('.part'))).toBe(false)
    })

    it('shows the song with its place in it, for a moment or until the music stops', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'panels:playing'))
      expect(r.lit).toBeGreaterThan(1000)
      expect((r.later as number) - (r.first as number)).toBeGreaterThanOrEqual(2)
      expect(r).toMatchObject({ gone: true, mode: 'eyes', screen_errors: [], notes: [] })
    })

    it('lets a timer tick by itself, gives it back after anything that covers it, and takes it off when told', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'panels:ticker'))
      expect(r.lit).toBeGreaterThan(1000)
      expect(r.ran).toBeGreaterThanOrEqual(2000)
      expect(r.ran).toBeLessThan(4000)
      expect(r).toMatchObject({ ticked: true, stayed: true, faces: ['ticker'], label: 'PASTA', held: 480000, screen_errors: [], notes: [] })
      expect(r.slept).not.toBe('ticker')
    })

    it('refuses a picture that stops halfway, and leaves nothing of it behind', async ({ server }) => {
      const r = passed(await run(server, await makeRobot(server.url), 'panels:cut'))
      expect(r).toMatchObject({ refused: true, left: [], mode: 'eyes' })
    })
  })

  describe('demo mode', () => {
    /** The settings a robot gets while a demo is on: the show travels with them. */
    const inDemo = (server: FakeServer) => {
      server.state.config.demo = { on: true, score: JSON.parse(JSON.stringify(buildShow({ greeting: 'HELLO OFFICE', message: 'Pico-Bot says hi!' }))) }
      server.state.config.version += 1
    }

    it('can carry out every step of the show the portal writes', async ({ server }) => {
      inDemo(server)
      const r = passed(await run(server, await makeRobot(server.url), 'shows:every_step'))
      expect(r.acts).toEqual(['hello', 'feelings', 'think', 'lights', 'clock', 'dance', 'bye'])
      expect(r.screen_errors).toEqual([])
      expect(r.seconds).toBe(Math.floor(showMs(buildShow({ greeting: 'HELLO OFFICE', message: 'Pico-Bot says hi!' })) / 1000))
      expect(r.mode).toBe('eyes')
    })

    it('plays an act by itself, start to finish, and is its usual self afterwards', async ({ server }) => {
      inDemo(server)
      const r = passed(await run(server, await makeRobot(server.url), 'shows:one_act'))
      expect(r.mode).toBe('idle')
      expect(r.events).toEqual(['show', 'show_end'])
      // "Waking up" is a little over seven seconds of waits; the eyes keep moving all through it.
      expect(r.took).toBeGreaterThan(6500)
      expect(r.took).toBeLessThan(11_000)
      expect(r.frames).toBeGreaterThan(80)
      expect(r.tune).toBeGreaterThan(0)
      expect(r.fidget_ok).toBe(true)
      expect(r.screen_errors).toEqual([])
      expect(r.loaded).toBe(false)
    })

    it('plays the show without a speaker or arms', async ({ server }) => {
      inDemo(server)
      const r = passed(await run(server, await makeRobot(server.url, { audio: false, servos: false, matrix: 'none' }), 'shows:one_act'))
      expect(r.mode).toBe('idle')
      expect(r.tune).toBe(0)
    })

    it('stops the show for the talk button, the portal, and anything it has to say', async ({ server }) => {
      inDemo(server)
      const r = passed(await run(server, await makeRobot(server.url), 'shows:stops'))
      expect(r).toMatchObject({ by_button: 'idle', listened: 0, said: true, show: true })
    })

    it('is not tripped up by a show that makes no sense', async ({ server }) => {
      inDemo(server)
      const r = passed(await run(server, await makeRobot(server.url), 'shows:odd_scores'))
      // Nothing to play is refused; steps that can't be done are skipped.
      expect(r.results).toEqual([true, false, false, false, false, false, true, true])
      expect(r.still_fine).toBe(true)
      expect(r.screen_errors).toEqual([])
    })

    it('keeps a brave face when the hotspot drops, and plays the show from its button', async ({ server }) => {
      inDemo(server)
      const r = passed(await run(server, await makeRobot(server.url), 'shows:hotspot_drops'))
      expect(r.chests).not.toContain('wifi')
      expect(r.chests).not.toContain('warning')
      expect(r.texts).toEqual([])
      // It did things by itself while nobody could reach it.
      expect(r.fidgets).toBeGreaterThan(1)
      expect(r.screen_errors).toEqual([])
    })

    it('starts alone when switched on before the hotspot is up, then joins it', async ({ server }) => {
      inDemo(server)
      const dir = await makeRobot(server.url)
      passed(await run(server, dir, 'shows:curly'))     // a first start at home: paired, settings kept
      server.state.mode = 'refuse'      // (on the bench the server is always in reach; out there, no Wi-Fi means no server)
      const r = passed(await run(server, dir, 'shows:cold_start', { BENCH_AIR: '{}' }))
      expect(r).toMatchObject({ offline: false, face: 'eyes', alone: false })
    })

    it('joins a hotspot whose name has a curly apostrophe, typed with a straight one', async ({ server }) => {
      const dir = await makeRobot(server.url, { wifiSsid: "Sam's iPhone" })
      const r = passed(await run(server, dir, 'shows:curly', { BENCH_AIR: JSON.stringify({ 'Sam\u2019s iPhone': ['secret', -50] }) }))
      expect(r.ssid).toBe('Sam\u2019s iPhone')
    })
  })
})
