// Starts the built server (.output, from `pnpm build`) on a spare port with an empty data folder,
// so these tests talk to the real thing over HTTP: middleware, routes and all.
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const entry = resolve(__dirname, '../../.output/server/index.mjs')

const freePort = () => new Promise<number>((done, fail) => {
  const s = createServer()
  s.once('error', fail)
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number }
    s.close(() => done(port))
  })
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are poked at freely in tests
type Json = any

export interface TestServer {
  url: string
  dataDir: string
  wakePort: number
  /** The robots' encrypted door (https, the server's own certificate). */
  doorPort: number
  log: () => string
  stop: () => Promise<void>
  /** fetch with JSON in and out; `cookie` and other headers pass through. */
  api: (path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string>; raw?: BodyInit }) => Promise<{ status: number; json: Json; text: string; headers: Headers }>
}

export async function startServer(env: Record<string, string> = {}, tries = 3): Promise<TestServer> {
  if (!existsSync(entry)) throw new Error('Build the server first: pnpm build')
  const port = await freePort()
  const wakePort = await freePort()
  const doorPort = await freePort()
  const dataDir = mkdtempSync(join(tmpdir(), 'pico-bot-api-'))
  let output = ''
  const child: ChildProcess = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', entry], {
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1', WAKE_PORT: String(wakePort), DOOR_PORT: String(doorPort), DOOR_HOST: '127.0.0.1', PICO_BOT_DISCOVERY: 'off', SPEECH_URL: 'http://127.0.0.1:9', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (d) => (output += d))
  child.stderr?.on('data', (d) => (output += d))
  const url = `http://127.0.0.1:${port}`
  const started = Date.now()
  for (;;) {
    // A port that was free a moment ago can be taken by the time the server wants it.
    if (tries > 1 && output.includes('EADDRINUSE')) {
      child.kill('SIGKILL')
      return startServer(env, tries - 1)
    }
    if (child.exitCode !== null) throw new Error(`The server stopped while starting:\n${output}`)
    const ok = await fetch(`${url}/api/updates`).then((r) => r.ok, () => false)
    if (ok) break
    if (Date.now() - started > 20_000) throw new Error(`The server didn't start:\n${output}`)
    await new Promise((r) => setTimeout(r, 100))
  }
  return {
    url,
    dataDir,
    wakePort,
    doorPort,
    log: () => output,
    stop: () => new Promise((done) => {
      child.once('exit', () => done())
      child.kill('SIGKILL')
    }),
    async api(path, init = {}) {
      const headers: Record<string, string> = { ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...init.headers }
      const r = await fetch(`${url}${path}`, { method: init.method ?? (init.body !== undefined || init.raw !== undefined ? 'POST' : 'GET'), headers, body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined), redirect: 'manual' })
      const text = await r.text()
      let json: unknown = null
      try {
        json = JSON.parse(text)
      } catch { /* not JSON */ }
      return { status: r.status, json, text, headers: r.headers }
    },
  }
}

/** A made-up robot: says hello, and (through the portal) gets paired. */
export function robot(server: TestServer, id: string, opts: { cookie?: string } = {}) {
  const secret = `secret-of-${id}-0123456789abcdef`
  const headers = { 'x-robot-id': id, authorization: `Bearer ${secret}` }
  const hello = (extra: Record<string, unknown> = {}) => server.api('/api/device/announce', { body: { id, secret, name: id, firmware: '0.10.0', board: 'simulator', capabilities: { audio: 'i2s' }, ...extra } })
  return {
    id,
    secret,
    headers,
    hello,
    async pair() {
      const a = await hello()
      const r = await server.api(`/api/discovery/${id}`, { body: { code: a.json.code }, headers: opts.cookie ? { cookie: opts.cookie } : {} })
      if (r.status !== 200) throw new Error(`pairing failed: ${r.status} ${r.text}`)
    },
    beat: (body: Record<string, unknown> = { state: { mode: 'idle', uptime: 10 } }) => server.api('/api/device/heartbeat', { body, headers }),
    get: (path: string) => server.api(path, { headers }),
  }
}
