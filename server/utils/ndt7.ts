// A small client for Measurement Lab's NDT speed test (protocol "ndt7"): one WebSocket that the test
// server fills for ten seconds (download), then one that this side fills (upload).
// The protocol: https://github.com/m-lab/ndt-server/blob/main/spec/ndt7-protocol.md
// Rules for programs that use it (a notice before the first test, at most 40 tests a day):
// https://www.measurementlab.net/develop/
import { randomFillSync } from 'node:crypto'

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

/** The speed over the last second or so, from running totals. */
function meter() {
  const marks: [number, number][] = []
  return (t: number, bytes: number): number => {
    marks.push([t, bytes])
    while (marks.length > 2 && t - marks[0]![0] > 1200) marks.shift()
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

/** This side sends as fast as the line takes it, in pieces that grow while it keeps up. The test server says how much arrived. */
export function measureUpload(url: string, onSample: (s: NdtSample) => void): Promise<{ mbps: number }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, PROTOCOL)
    let start = 0
    let end = 0
    let total = 0
    let closed = false
    let arrived: { bytes: number; micros: number } | null = null
    let sent = { bytes: 0, ms: 0 }
    let data = randomFillSync(new Uint8Array(1 << 13))
    const rate = meter()
    const theirs = meter()
    let heard: number | null = null
    const out = () => Math.max(0, total - ws.bufferedAmount)
    const tick = setInterval(() => {
      if (!start || closed) return
      const t = performance.now()
      sent = { bytes: out(), ms: t - start }
      // What the test server counted is steadier than what has left this side's queue.
      const mine = rate(t, sent.bytes)
      onSample({ mbps: heard ?? (sent.ms > 1000 ? mine : 0), progress: Math.min(1, sent.ms / TEST_MS) })
    }, 200)
    const opening = setTimeout(() => !start && ws.close(), 8000)
    const pump = () => {
      if (closed) return
      if (performance.now() >= end) {
        sent = { bytes: out(), ms: performance.now() - start }
        ws.close(1000)
        // A server that doesn't say goodbye back is not waited for long.
        setTimeout(finish, 3000)
        return
      }
      if (data.length < MAX_MESSAGE && out() >= 16 * data.length) data = randomFillSync(new Uint8Array(data.length * 2))
      // A few pieces are kept waiting, so there is always more to send.
      if (ws.bufferedAmount < 7 * data.length) {
        ws.send(data)
        total += data.length
      }
      setImmediate(pump)
    }
    ws.onopen = () => {
      start = performance.now()
      end = start + TEST_MS
      rate(start, 0)
      pump()
    }
    ws.onmessage = (ev) => {
      const info = read(ev.data).TCPInfo
      if (info && typeof info.BytesReceived === 'number' && typeof info.ElapsedTime === 'number' && info.ElapsedTime > 0) {
        arrived = { bytes: info.BytesReceived, micros: info.ElapsedTime }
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
      if (!start) reject(new Error('The test server did not take the upload.'))
      else if (arrived && arrived.bytes > 0) resolve({ mbps: arrived.bytes * 8 / arrived.micros })
      else if (sent.bytes > 0 && sent.ms > 0) resolve({ mbps: sent.bytes * 8 / sent.ms / 1000 })
      else reject(new Error('The test server did not take the upload.'))
    }
  })
}
