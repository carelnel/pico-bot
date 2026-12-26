// Finding a radio station by its name, in Radio Browser: a free directory kept by volunteers, no
// account or key needed (https://www.radio-browser.info). Only the words typed in the search are sent.
import type { FoundStation } from '../../shared/stations'

/** One of its servers, and the name that stands for whichever of them is up. */
const bases = () => (process.env.PICO_BOT_RADIO_BROWSER ? [process.env.PICO_BOT_RADIO_BROWSER.replace(/\/+$/, '')] : ['https://de1.api.radio-browser.info', 'https://all.api.radio-browser.info'])

async function ask(path: string): Promise<Row[] | null> {
  for (const base of bases()) {
    const response = await fetch(`${base}${path}`, { headers: { 'user-agent': 'pico-bot' }, signal: AbortSignal.timeout(8000) }).catch(() => null)
    const rows = response?.ok ? ((await response.json().catch(() => null)) as Row[] | null) : null
    if (Array.isArray(rows)) return rows
  }
  return null
}

interface Row { stationuuid?: string; name?: string; url?: string; url_resolved?: string; country?: string; tags?: string; codec?: string; bitrate?: number; hls?: number }

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : '')

export async function findStations(query: string): Promise<FoundStation[]> {
  const q = new URLSearchParams({ name: query, limit: '40', hidebroken: 'true', order: 'clickcount', reverse: 'true' })
  const rows = await ask(`/json/stations/search?${q}`)
  if (!rows) throw createError({ statusCode: 502, statusMessage: 'The station directory (radio-browser.info) didn\'t answer. Try again in a moment, or type the address in yourself.' })
  const seen = new Set<string>()
  const found: FoundStation[] = []
  for (const r of rows) {
    const url = clean(r.url_resolved, 301) || clean(r.url, 301)
    const name = clean(r.name, 40)
    // (The settings keep addresses of up to 300 characters.)
    if (!name || url.length > 300 || !/^https?:\/\//i.test(url) || !URL.canParse(url) || seen.has(url)) continue
    seen.add(url)
    found.push({ name, url, country: clean(r.country, 60), tags: clean(r.tags, 200).split(',').map((t) => t.trim()).filter(Boolean).slice(0, 3), codec: clean(r.codec, 12), bitrate: Number(r.bitrate) > 0 ? Number(r.bitrate) : 0 })
    if (found.length >= 12) break
  }
  return found
}
