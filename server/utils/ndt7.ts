// A small client for Measurement Lab's NDT speed test (protocol "ndt7"): one WebSocket that the test
// server fills for ten seconds (download), then one that this side fills (upload).
// The protocol: https://github.com/m-lab/ndt-server/blob/main/spec/ndt7-protocol.md
// Rules for programs that use it (a notice before the first test, at most 40 tests a day):
// https://www.measurementlab.net/develop/
import { randomFillSync } from 'node:crypto'
import { connect } from 'node:net'

const PROTOCOL = 'net.measurementlab.ndt.v7'
const LOCATE = 'https://locate.measurementlab.net/v2/nearest/ndt/ndt7'
/** A test runs for up to ten seconds; a server that goes on longer is hung up on. */
const TEST_MS = 10_000
const MAX_MESSAGE = 1 << 20

export interface NdtServer { download: string; upload: string; place: string }
export interface NdtSample { mbps: number; progress: number }

/**
 * Test servers near this connection, nearest first. PICO_BOT_SPEEDTEST_URL points somewhere else:
 * at one's own NDT server (ws://host:port) or at another list of them (https://...).
 */
export async function findServers(version: string): Promise<NdtServer[]> {
  const about = `client_name=pico-bot&client_version=${encodeURIComponent(version)}`
  const own = process.env.PICO_BOT_SPEEDTEST_URL?.trim().replace(/\/+$/, '')
  if (own && /^wss?:\/\//.test(own)) {
    return [{ download: `${own}/ndt/v7/download?${about}`, upload: `${own}/ndt/v7/upload?${about}`, place: new URL(own).hostname }]
  }
  const response = await fetch(`${own || LOCATE}?${about}`, { signal: AbortSignal.timeout(8000) }).catch(() => {
    throw new Error('The speed test service could not be reached. The internet may be down.')
  })
  // Asked too often: the list says so with an empty answer.
  if (response.status === 204 || response.status === 429) throw new Error('The speed test service is busy, or has had enough tests from this connection for today.')
  if (!response.ok) throw new Error(`The speed test service answered ${response.status}.`)
  const body = await response.json() as { results?: { location?: { city?: string; country?: string }; urls?: Record<string, string> }[] }
  const servers: NdtServer[] = []
  for (const r of body.results ?? []) {
    const download = r.urls?.['wss:///ndt/v7/download'] ?? r.urls?.['ws:///ndt/v7/download']
    const upload = r.urls?.['wss:///ndt/v7/upload'] ?? r.urls?.['ws:///ndt/v7/upload']
    if (download && upload) servers.push({ download, upload, place: [r.location?.city, r.location?.country].filter(Boolean).join(', ') })
  }
  if (!servers.length) throw new Error('The speed test service did not name a test server.')
  return servers
}

/**
 * The ping: how long the test server takes to answer a knock on its door, the quickest of a few
 * tries, in milliseconds. (The download refines it afterwards with what the test server measured.)
 */
export async function measurePing(url: string, tries = 5): Promise<number | null> {
  const to = new URL(url)
  const port = Number(to.port) || (to.protocol === 'wss:' ? 443 : 80)
  let best: number | null = null
  for (let i = 0; i < tries; i++) {
    const took = await new Promise<number | null>((resolve) => {
      const began = performance.now()
      const socket = connect({ host: to.hostname, port })
      const end = (ms: number | null) => {
        socket.destroy()
        resolve(ms)
      }
      socket.setTimeout(1500, () => end(null))
      socket.once('connect', () => end(performance.now() - began))
      socket.once('error', () => end(null))
    })
    if (took === null) break
    best = best === null ? took : Math.min(best, took)
  }
  return best
}

/** The speed over the last second or so, from running totals. */
function meter(windowMs = 1200) {
  const marks: [number, number][] = []
  return (t: number, bytes: number): number => {
    marks.push([t, bytes])
    while (marks.length > 2 && t - marks[0]![0] > windowMs) marks.shift()
    const [t0, b0] = marks[0]!
    return t > t0 ? Math.max(0, (bytes - b0) * 8 / (t - t0) / 1000) : 0
  }
}

interface ServerMeasurement { TCPInfo?: { MinRTT?: number; BytesReceived?: number; ElapsedTime?: number } }

function read(data: unknown): ServerMeasurement {
  try {
    return typeof data === 'string' ? JSON.parse(data) as ServerMeasurement : {}
  } catch {
    return {}
  }
}

/** The test server sends as fast as the line takes it. Resolves with the average and the quickest round trip it saw. */
export function measureDownload(url: string, onSample: (s: NdtSample) => void): Promise<{ mbps: number; ping: number | null }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, PROTOCOL)
    ws.binaryType = 'arraybuffer'
    let start = 0
    let last = 0
    let total = 0
    let ping: number | null = null
    const rate = meter()
    const tick = setInterval(() => {
      if (!start) return
      const t = performance.now()
      onSample({ mbps: rate(t, total), progress: Math.min(1, (t - start) / TEST_MS) })
    }, 200)
    const opening = setTimeout(() => !start && ws.close(), 8000)
    const tooLong = setTimeout(() => ws.close(), TEST_MS + 13_000)
    ws.onopen = () => {
      start = last = performance.now()
      rate(start, 0)
    }
    ws.onmessage = (ev) => {
      last = performance.now()
      if (typeof ev.data === 'string') {
        total += ev.data.length
        const rtt = read(ev.data).TCPInfo?.MinRTT
        if (typeof rtt === 'number' && rtt > 0) ping = rtt / 1000
      } else total += (ev.data as ArrayBuffer).byteLength
      // Some servers keep sending a little past the ten seconds; that is enough.
      if (last - start > TEST_MS + 3000) ws.close()
    }
    ws.onerror = () => {}
    ws.onclose = () => {
      clearInterval(tick)
      clearTimeout(opening)
      clearTimeout(tooLong)
      if (!start || !total || last <= start) reject(new Error('The test server did not send anything.'))
      else resolve({ mbps: total * 8 / (last - start) / 1000, ping })
    }
  })
}

/**
 * This side sends as fast as the line takes it, in pieces that grow while it keeps up.
 * The speed is counted on this side, from what has left for the line. A test server that reports
 * what arrived is believed over that while its reports keep coming, and not once they stop: some
 * send one report and then nothing, which must not leave the dial at nought or the result at
 * whatever the first quarter second was.
 */
export function measureUpload(url: string, onSample: (s: NdtSample) => void): Promise<{ mbps: number }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, PROTOCOL)
    let start = 0
    let end = 0
    let total = 0
    let closed = false
    let arrived: { bytes: number; micros: number; at: number } | null = null
    let reports = 0
    let stopped = 0
    let sent = { bytes: 0, ms: 0 }
    let base: { bytes: number; ms: number } | null = null
    let sampled = 0
    let data = randomFillSync(new Uint8Array(1 << 13))
    // Counted on this side it comes in lumps (a piece leaves the queue all at once), so over a longer stretch.
    const left = meter(2500)
    const handed = meter(2500)
    const theirs = meter()
    let heard = 0
    const out = () => Math.max(0, total - ws.bufferedAmount)
    /** Tells how fast it is going, a few times a second. Called from a timer and from the sending itself, so a busy moment can't silence it. */
    const sample = () => {
      const t = performance.now()
      if (!start || closed || stopped || t - sampled < 180) return
      sampled = t
      sent = { bytes: out(), ms: t - start }
      // The first half second mostly fills buffers along the way, which is not speed: counting starts after it.
      if (sent.ms < 500) return onSample({ mbps: 0, progress: sent.ms / TEST_MS })
      base ??= { ...sent }
      // What has left the queue; if the queue's size can't be read, what was put in (the queue is short, so over a second that is the same).
      const mine = left(t, sent.bytes) || handed(t, total)
      const fresh = arrived !== null && heard > 0 && t - arrived.at < 800
      onSample({ mbps: fresh ? heard : mine, progress: Math.min(1, sent.ms / TEST_MS) })
    }
    const tick = setInterval(sample, 200)
    const opening = setTimeout(() => !start && ws.close(), 8000)
    const pump = () => {
      if (closed) return
      if (performance.now() >= end) {
        stopped = performance.now()
        sent = { bytes: out() || total, ms: stopped - start }
        ws.close(1000)
        // A server that doesn't say goodbye back is not waited for long.
        setTimeout(finish, 3000)
        return
      }
      // Bigger pieces for a faster line, but never more than it carries in a tenth of a second or so.
      if (data.length < MAX_MESSAGE && out() >= 16 * data.length && out() / (performance.now() - start) * 100 >= data.length) data = randomFillSync(new Uint8Array(data.length * 2))
      // A few pieces are kept waiting, so there is always more to send.
      if (ws.bufferedAmount < 7 * data.length) {
        ws.send(data)
        total += data.length
      }
      sample()
      setImmediate(pump)
    }
    ws.onopen = () => {
      start = performance.now()
      end = start + TEST_MS
      pump()
    }
    ws.onmessage = (ev) => {
      const info = read(ev.data).TCPInfo
      if (info && typeof info.BytesReceived === 'number' && typeof info.ElapsedTime === 'number' && info.ElapsedTime > 0) {
        reports++
        arrived = { bytes: info.BytesReceived, micros: info.ElapsedTime, at: performance.now() }
        heard = theirs(info.ElapsedTime / 1000, info.BytesReceived)
      }
    }
    ws.onerror = () => {}
    ws.onclose = () => finish()
    function finish() {
      if (closed) return
      closed = true
      clearInterval(tick)
      clearTimeout(opening)
      if (!start) return reject(new Error('The test server did not take the upload.'))
      const from = base && sent.ms - base.ms > 2000 ? base : { bytes: 0, ms: 0 }
      const mine = sent.bytes > from.bytes ? (sent.bytes - from.bytes) * 8 / (sent.ms - from.ms) / 1000 : 0
      // The server's count covers the whole test only if it was still reporting near the end.
      const whole = arrived !== null && arrived.bytes > 0 && reports >= 3 && arrived.at > (stopped || performance.now()) - 1500
      const theirCount = arrived ? arrived.bytes * 8 / arrived.micros : 0
      console.log(`[speedtest] upload: ${mine.toFixed(1)} Mbps counted here, ${reports} reports from the test server${arrived ? ` (${theirCount.toFixed(1)} Mbps, last ${Math.round((stopped || performance.now()) - arrived.at)} ms before the end)` : ''}`)
      if (whole) resolve({ mbps: theirCount })
      else if (mine > 0) resolve({ mbps: mine })
      else if (theirCount > 0) resolve({ mbps: theirCount })
      else reject(new Error('The test server did not take the upload.'))
    }
  })
}
