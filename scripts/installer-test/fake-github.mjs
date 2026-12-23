#!/usr/bin/env node
// A pretend GitHub for testing the installer: serves the releases in a folder the way
// api.github.com does, and can be told to misbehave.
//
//   node fake-github.mjs <folder> [port]
//
// <folder> holds one folder per release, named by its tag: v0.9.0/install.sh and
// v0.9.0/pico-bot-0.9.0.tar.gz. Point the installer at it with PICO_BOT_API_URL=http://127.0.0.1:<port>.
//
// Two small files in <folder> steer it, read on every request:
//   latest   the tag "releases/latest" answers with (default: the highest version there)
//   fault    what goes wrong next: "api-down" (the release list answers 503), "truncate" (the
//            tarball stops halfway), "corrupt" (right length, wrong bytes), "flaky" (the first try
//            of each download is cut off, the second works), "no-installer" (the release has no
//            install.sh attached). Empty or missing: nothing goes wrong.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const root = process.argv[2]
const port = Number(process.argv[3] ?? 8765)
if (!root) {
  console.error('usage: fake-github.mjs <folder> [port]')
  process.exit(2)
}
const base = `http://127.0.0.1:${port}`
const read = (name) => (existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8').trim() : '')
const parts = (tag) => tag.replace(/^v/, '').split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p))
const newer = (a, b) => {
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === y[i]) continue
    if (x[i] === undefined) return 1
    if (y[i] === undefined) return -1
    return x[i] > y[i] ? 1 : -1
  }
  return 0
}
const tags = () => readdirSync(root).filter((d) => /^v\d/.test(d) && statSync(join(root, d)).isDirectory()).sort(newer)
const seen = new Map()
let lastFault = ''

function release(tag, fault) {
  const dir = join(root, tag)
  const assets = readdirSync(dir)
    .filter((name) => !(fault === 'no-installer' && name === 'install.sh'))
    .map((name) => {
      const bytes = readFileSync(join(dir, name))
      return { name, size: bytes.length, url: `${base}/assets/${tag}/${name}`, browser_download_url: `${base}/assets/${tag}/${name}`, digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}` }
    })
  return { tag_name: tag, name: `Pico-Bot ${tag.slice(1)}`, html_url: `${base}/release/${tag}`, published_at: new Date().toISOString(), body: '', assets }
}

createServer((req, res) => {
  const fault = read('fault')
  if (fault !== lastFault) seen.clear()
  lastFault = fault
  const url = new URL(req.url, base)
  const send = (status, body, type = 'application/json') => {
    res.writeHead(status, { 'content-type': type })
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
  }
  console.log(new Date().toISOString().slice(11, 19), req.method, url.pathname, fault ? `[${fault}]` : '')
  let m
  if ((m = url.pathname.match(/^\/repos\/[^/]+\/[^/]+\/releases\/(latest|tags\/(.+))$/))) {
    if (fault === 'api-down') return send(503, { message: 'Service unavailable' })
    const all = tags()
    const tag = m[2] ?? (read('latest') || all.at(-1))
    if (!tag || !all.includes(tag)) return send(404, { message: 'Not Found' })
    return send(200, release(tag, fault))
  }
  if ((m = url.pathname.match(/^\/assets\/(v[^/]+)\/([^/]+)$/))) {
    const file = join(root, m[1], m[2])
    if (!existsSync(file)) return send(404, { message: 'Not Found' })
    let bytes = readFileSync(file)
    const tries = (seen.get(url.pathname) ?? 0) + 1
    seen.set(url.pathname, tries)
    const cut = fault === 'truncate' || (fault === 'flaky' && tries % 2 === 1)
    if (fault === 'corrupt' && m[2].endsWith('.tar.gz')) {
      bytes = Buffer.from(bytes)
      for (let i = 100; i < bytes.length; i += 97) bytes[i] ^= 0xff
    }
    if (cut && m[2].endsWith('.tar.gz')) {
      // Promise the whole file, send half, and hang up: what a dropped connection looks like.
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bytes.length })
      res.write(bytes.subarray(0, bytes.length >> 1))
      return setTimeout(() => res.destroy(), 200)
    }
    return send(200, bytes, 'application/octet-stream')
  }
  send(404, { message: 'Not Found' })
}).listen(port, '127.0.0.1', () => console.log(`pretend GitHub on ${base}, releases: ${tags().join(' ')}`))
