// The firmware test bench: runs the robot's real MicroPython files under MicroPython's unix port,
// with pretend hardware (tests/firmware/stubs) and a pretend server that can misbehave
// (fake-server.mjs). See tests/firmware/README.md.
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FirmwareRequest } from '../../shared/boards'
// @ts-expect-error a plain script, shared with scenarios run by hand
import { startFakeServer } from './fake-server.mjs'

const here = import.meta.dirname
export const firmwareDir = join(here, '..', '..', 'firmware')

/** The MicroPython unix binary: $MICROPYTHON, one on the PATH, or a local build. Null: the bench is skipped. */
export function findMicropython(): string | null {
  const candidates = [process.env.MICROPYTHON, 'micropython']
  for (const c of candidates) {
    if (!c) continue
    const r = spawnSync(c, ['-c', 'import framebuf, asyncio, hashlib; print("ok")'], { encoding: 'utf8' })
    if (r.status === 0 && r.stdout.includes('ok')) return c
  }
  return null
}

export interface FakeServer {
  port: number
  url: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  state: Record<string, any>
  stop: () => Promise<void>
}
/** A pretend server that hands out the settings a real one would (all the defaults). */
export async function fakeServer(): Promise<FakeServer> {
  process.env.DATA_DIR ??= mkdtempSync(join(tmpdir(), 'pico-bot-bench-data-'))
  const { getSettings, robotConfig } = await import('../../server/utils/settings')
  const server: FakeServer = await startFakeServer()
  server.state.config = JSON.parse(JSON.stringify(robotConfig({}, getSettings())))
  return server
}

/** The files the portal makes for every robot (face data, chest frames, ...), by name. */
export async function madeFiles(): Promise<Record<string, string>> {
  const f = await import('../../server/utils/firmware')
  return { 'chest_frames.py': f.chestFramesPy(), 'face_data.py': f.faceDataPy(), 'moves_data.py': f.movesDataPy(), 'season_data.py': f.seasonDataPy(), 'clock_data.py': f.clockDataPy(), 'startup_data.py': f.startupDataPy(), 'setup_data.py': f.setupDataPy(), 'version.py': f.versionPy(), 'roots.py': (await import('../../server/utils/roots')).rootsPy() }
}

/** Every program file a robot fetches when it updates, as the server would hand them out. */
export async function programFiles(): Promise<Record<string, string>> {
  const f = await import('../../server/utils/firmware')
  const out: Record<string, string> = { ...(await madeFiles()) }
  for (const name of f.firmwareFiles) out[name] = readFileSync(join(firmwareDir, name), 'utf8')
  return out
}

export interface RobotOptions extends Partial<FirmwareRequest> {
  /** Extra or replaced files on the robot. */
  files?: Record<string, string>
}

/** A fresh "board": a folder holding what Thonny would have copied onto it. */
export async function makeRobot(serverUrl: string, options: RobotOptions = {}): Promise<string> {
  process.env.DATA_DIR ??= mkdtempSync(join(tmpdir(), 'pico-bot-bench-data-'))
  const f = await import('../../server/utils/firmware')
  const dir = mkdtempSync(join(tmpdir(), 'pico-bot-robot-'))
  for (const name of readdirSync(firmwareDir)) if (name.endsWith('.py')) cpSync(join(firmwareDir, name), join(dir, name))
  for (const [name, text] of Object.entries(await madeFiles())) writeFileSync(join(dir, name), text)
  const { files, ...req } = options
  writeFileSync(join(dir, 'config.py'), f.configPy({
    board: 'firebeetle2_s3', robotName: 'Bench', wifiSsid: 'home', wifiPassword: 'secret', serverUrl,
    matrix: 'max7219', audio: true, servos: true, touch: 'none', presence: true, knob: true, pins: {}, ...req,
  } as FirmwareRequest))
  for (const [name, text] of Object.entries(files ?? {})) writeFileSync(join(dir, name), text)
  return dir
}

export interface Run {
  /** 0 passed, 3 failed, 42 machine.reset(), 99 a panic, 4 main.py returned, null: killed after the time limit. */
  code: number | null
  out: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  result: Record<string, any> | null
}

/** Powers the board on: runs main.py with one scenario beside it, until the scenario ends or the robot restarts. */
export function boot(micropython: string, dir: string, scenario: string, port: number, env: Record<string, string> = {}, limitMs = 90_000): Promise<Run> {
  return new Promise((resolve) => {
    const child = spawn(micropython, ['-X', 'heapsize=24M', join(here, 'boot.py'), scenario], { cwd: dir, env: { ...process.env, BENCH_PORT: String(port), ...env } })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { out += d })
    const timer = setTimeout(() => child.kill('SIGKILL'), limitMs)
    child.on('close', (code) => {
      clearTimeout(timer)
      const line = out.split('\n').find((l) => l.startsWith('RESULT '))
      resolve({ code, out, result: line ? JSON.parse(line.slice(7)) : null })
    })
  })
}

/** What reset reason the next start sees after a run ended with this exit code, on this kind of chip. */
export function causeAfter(code: number | null, platform = 'esp32'): string {
  // 1 power, 2 hard (ESP32: machine.reset() or a panic), 3 watchdog (Pico: machine.reset()).
  if (code === 42 || code === 99) return platform === 'esp32' ? '2' : '3'
  return '1'
}

export const has = (dir: string, name: string) => existsSync(join(dir, name))
export const read = (dir: string, name: string) => readFileSync(join(dir, name), 'utf8')
