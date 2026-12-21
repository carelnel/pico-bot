// Checks the built server (pnpm build) hands out a firmware zip whose .py files are the real source.
// `nuxt dev` gives server assets back as text, the build gives some as bytes, so only the build shows it.
// Usage: node scripts/check-firmware-zip.mjs   (after pnpm build)
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'

const root = join(import.meta.dirname, '..')
const port = 8195 + Math.floor(Math.random() * 500)
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(root, '.output/server/index.mjs')], {
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: mkdtempSync(join(tmpdir(), 'pico-bot-check-')) },
  stdio: ['ignore', 'inherit', 'inherit'],
})
const fail = (msg) => { console.error(`✗ ${msg}`); server.kill(); process.exit(1) }

const body = {
  board: 'firebeetle2_s3', robotName: 'Zip Check', wifiSsid: 'home', wifiPassword: 'secret',
  serverUrl: 'http://192.168.1.20:8095', matrix: 'max7219', audio: true, servos: true, touch: 'none', pins: {},
}
let res
for (let i = 0; i < 50 && !res; i++) {
  await new Promise((r) => setTimeout(r, 200))
  res = await fetch(`http://127.0.0.1:${port}/api/firmware`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined)
}
if (!res) fail('the built server did not start')
if (!res.ok) fail(`POST /api/firmware answered ${res.status}`)
const files = unzipSync(new Uint8Array(await res.arrayBuffer()))
const names = Object.keys(files)
if (!names.length) fail('the zip is empty')
for (const path of names) {
  const name = path.split('/').pop()
  const text = strFromU8(files[path])
  if (/^\d+,\d+,\d+/.test(text)) fail(`${name} holds byte values instead of source`)
  let source
  try { source = readFileSync(join(root, 'firmware', name), 'utf8') } catch { continue } // generated (config.py, *_data.py)
  if (text !== source) fail(`${name} differs from firmware/${name}`)
}
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const config = strFromU8(files[names.find((n) => n.endsWith('/config.py'))])
if (!config.includes(`FIRMWARE_VERSION = "${pkg.version}"`)) fail(`config.py does not say FIRMWARE_VERSION = "${pkg.version}"`)
console.log(`✓ firmware zip from the built server: ${names.length} files, all real source, version ${pkg.version}`)
server.kill()
