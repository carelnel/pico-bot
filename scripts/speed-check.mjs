// The speed test from end to end: the built server measures a stand-in for Measurement Lab's test
// server (tests/speedtest/fake-ndt.mjs, 80 megabits down and 20 up), the real firmware under
// MicroPython shows the dial and the result on its face, and says the result at the end.
//
//   pnpm build && MICROPYTHON=/path/to/micropython node scripts/speed-check.mjs [folder for pictures]
//
// With a folder, pictures of the face are saved there (.ppm) as the test goes.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startFakeAi } from './fake-ai.mjs'
import { boardFrom, findMicropython, pair, powerOn, sleep, startPortal, startSpeech, until } from './robot-check.mjs'
import { startFakeNdt } from '../tests/speedtest/fake-ndt.mjs'

const micropython = findMicropython()
if (!micropython) {
  console.log('No micropython found ($MICROPYTHON or on the PATH): nothing checked. tests/firmware/README.md says how to build it.')
  process.exit(process.env.CI ? 1 : 0)
}
const shots = process.argv[2] ? resolve(process.argv[2]) : null
if (shots) mkdirSync(shots, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? `  (${detail})` : ''}`)
}
const near = (got, want) => typeof got === 'number' && Math.abs(got - want) / want < 0.2

const dataDir = mkdtempSync(join(tmpdir(), 'pico-speed-check-'))
const ai = await startFakeAi(0)
const speech = await startSpeech()
const ndt = await startFakeNdt({ down: 80, up: 20, seconds: 5 })
process.env.PICO_BOT_SPEEDTEST_URL = ndt.locate
const portal = await startPortal({ dataDir, port: 18200 + Math.floor(Math.random() * 300), aiPort: ai.port, speechPort: speech.port })
let robot
try {
  const { api } = portal
  await api('PUT', '/api/settings/weather', { enabled: false }).catch(() => {})
  await api('PUT', '/api/settings/voice', { listenSeconds: 20 })
  robot = powerOn(micropython, await boardFrom(portal, 'Pico'), { quiet: !process.env.DEBUG })
  const id = await pair(portal, robot, 'Pico')
  // No greetings of its own: on a holiday "Merry Christmas!" would come in the middle and be taken for the result.
  await api('PUT', '/api/settings/quirks', { enabled: false })
  const shot = async (name) => {
    if (!shots) return
    robot.order(`shot ${join(shots, name)}.ppm`)
    await until(() => robot.out.includes(`SHOT ${join(shots, name)}.ppm`), 10, `a picture of ${name}`)
  }
  const talk = async (sentence) => {
    speech.heard = sentence
    const plays = robot.plays.length
    await robot.press()
    await until(() => robot.plays.length > plays, 40, `an answer to "${sentence}"`)
  }
  const said = async () => (await api('GET', `/api/robots/${id}/conversations`))[0]?.reply ?? ''

  console.log('\nBefore speed tests are switched on')
  check('the portal is refused', await api('POST', '/api/speedtest', { robotId: id }).then(() => false, (e) => /409/.test(e.message)))
  await talk('run a speed test')
  check('the robot says where to switch them on', /switched on/.test(await said()), await said())
  check('and nothing was measured', ndt.seen.located === 0)

  console.log('\nAsked out loud')
  check('switching them on is remembered', (await api('POST', '/api/speedtest', { agree: true })).agreed === true)
  await until(() => robot.see.mode === 'idle', 20, 'it to rest')
  await talk('how fast is the internet')
  check('it says it is starting', /test/i.test(await said()), await said())
  check('a second one is turned away meanwhile', await api('POST', '/api/speedtest', {}).then(() => false, (e) => /409/.test(e.message)))
  await until(() => robot.see.screen === 'speed', 20, 'the dial on its face')
  check('the dial is on its face', true)
  // A reaction sent meanwhile has its steps to play over three seconds: the dial keeps the face.
  const reacted = Date.now()
  await api('POST', `/api/robots/${id}/commands`, { type: 'react', name: 'cheer' })
  let strayed = 0
  const before = robot.plays.length
  const live = { down: 0, up: 0 }
  let taken = { down: false, up: false, ping: false }
  let pinged = null
  const state = await until(async () => {
    const s = await api('GET', '/api/speedtest')
    if (s.phase === 'ping' && s.ping !== null) {
      pinged = s.ping
      if (!taken.ping) {
        taken.ping = true
        await sleep(500)
        await shot('0-ping')
      }
    }
    if (Date.now() - reacted > 2600 && Date.now() - reacted < 5500 && robot.see.screen !== 'speed') strayed += 1
    if (s.phase === 'download' || s.phase === 'upload') {
      const key = s.phase === 'download' ? 'down' : 'up'
      live[key] = Math.max(live[key], s.mbps)
      if (!taken[key] && s.progress > 0.25) {
        taken[key] = true
        await shot(key === 'down' ? '1-download' : '2-upload')
      }
    }
    return !s.running && s
  }, 60, 'the test to finish')
  check('the server measured the download', state.phase === 'done' && near(state.down, 80), `${state.down?.toFixed(1)} Mbps`)
  check('and the upload', near(state.up, 20), `${state.up?.toFixed(1)} Mbps`)
  check('and the ping', state.ping === 12, `${state.ping} ms`)
  check('the ping had its moment on the dial first', pinged !== null && pinged < 100, `${pinged?.toFixed(1)} ms`)
  check('the dial followed along', near(live.down, 80) && near(live.up, 20), `${live.down.toFixed(0)} down, ${live.up.toFixed(0)} up`)
  check('a reaction sent meanwhile did not take the face from the dial', strayed === 0, `${strayed} looks away`)
  check('it asked the way Measurement Lab wants', ndt.seen.protocols.every((p) => p === 'net.measurementlab.ndt.v7') && ndt.seen.downloads === 1 && ndt.seen.uploads === 1)
  check('the result is kept', state.history.length === 1 && state.history[0].place === 'Johannesburg, ZA' && state.history[0].robotId === id)
  await sleep(600)
  check('the result is on its face', robot.see.screen === 'speed')
  await shot('3-result')
  await until(() => robot.plays.length > before, 30, 'it to say the result')
  const commands = await api('GET', `/api/robots/${id}/commands`)
  const result = commands.find((c) => c.type === 'say')?.payload.text ?? ''
  check('it says the result', /80 megabits/.test(result) && /20 megabits/.test(result) && /12 milliseconds/.test(result), result)
  check('the dial command went well', commands.find((c) => c.type === 'speedtest')?.status === 'done' || commands.find((c) => c.type === 'speedtest')?.status === 'sent', commands.find((c) => c.type === 'speedtest')?.status)
  await until(() => robot.see.screen === 'speed' && robot.see.mode === 'idle', 20, 'the result to come back after it spoke')
  check('the result comes back after it has spoken', true)
  await until(() => robot.see.screen === 'eyes' && robot.see.mode === 'idle', 30, 'its eyes to come back')
  check('then its eyes come back', true)

  console.log('\nFrom the portal, against a test server that says once what arrived and then nothing')
  await until(() => robot.see.screen === 'eyes' && robot.see.mode === 'idle', 40, 'its eyes to come back')
  ndt.how.reports = 1
  await api('POST', '/api/speedtest', { robotId: id })
  const ups = []
  // New settings arriving halfway (its mood changes its resting look by itself) used to put the
  // resting face and chest back in the middle of the test.
  let changed = false
  let lost = 0
  let arrows = 0
  const quiet = await until(async () => {
    const s = await api('GET', '/api/speedtest')
    if (s.phase === 'download' && s.progress > 0.3 && !changed) {
      changed = true
      const was = robot.see.config
      await api('PUT', '/api/settings/chest', { idleAnimation: 'sleeping' })
      await until(() => robot.see.config !== was, 10, 'the new settings to reach it')
    }
    if (changed && s.running && (s.phase === 'download' || s.phase === 'upload')) {
      if (robot.see.screen !== 'speed') lost += 1
      if (robot.see.chest === '_matrix') arrows += 1
      else if (s.progress > 0.1) lost += 1
    }
    if (s.phase === 'upload' && s.progress > 0.2) ups.push(s.mbps)
    return !s.running && s
  }, 60, 'the test to finish')
  const moving = ups.filter((v) => v > 2).length
  check('the upload still shows on the dial as it goes', ups.length > 10 && moving >= ups.length * 0.9, `${moving} of ${ups.length} looks showed a speed`)
  check('and the result is the whole upload, not its first moment', near(quiet.up, 20), `${quiet.up?.toFixed(1)} Mbps`)
  check('new settings halfway leave the dial and the arrows where they are', changed && arrows > 10 && lost === 0, `${lost} looks without them, ${arrows} with the arrows`)
  delete ndt.how.reports
  await until(() => robot.plays.length > before + 1, 30, 'it to say the second result')

  console.log('\nFrom the portal, with the test service down')
  await ndt.close()
  await api('POST', '/api/speedtest', { robotId: id })
  const failed = await until(async () => {
    const s = await api('GET', '/api/speedtest')
    return !s.running && s
  }, 60, 'the test to give up')
  check('it gives up and says why', failed.phase === 'failed' && /could not be reached/.test(failed.error), failed.error)
  check('nothing is added to the results', failed.history.length === 2)
  await until(() => robot.see.screen === 'eyes' && robot.see.mode === 'idle', 40, 'its eyes to come back')
  check('the robot is itself again', robot.child.exitCode === null && robot.restarts === 0)
  const errors = robot.out.split('\n').filter((l) => /Traceback|Error:/.test(l) && !/speed test:/.test(l))
  check('nothing went wrong on the robot', errors.length === 0, errors.slice(0, 2).join(' | '))
} catch (error) {
  check(`stopped: ${error.message}`, false)
  if (robot) console.log(robot.out.split('\n').slice(-30).join('\n'))
  console.log(portal.log.split('\n').slice(-15).join('\n'))
} finally {
  await robot?.unplug()
  await portal.stop()
  await ndt.close().catch(() => {})
  ai.close?.()
  speech.close()
  rmSync(dataDir, { recursive: true, force: true })
}
const bad = results.filter((r) => !r.ok)
console.log(`\n${results.length - bad.length} of ${results.length} checks passed`)
process.exit(bad.length ? 1 : 0)
